import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  findPage,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@kerykes/core';

import { PushSubscriptionEntity } from './push-subscription.entity.js';

/**
 * The caller's push subscriptions (`../docs/push.md`, Push subscriptions):
 * per user and installation, with any of the person's own tokens (users
 * only: never a session, task or service account's token).
 */
@Injectable()
export class PushSubscriptionsService {
  constructor(
    @InjectRepository(PushSubscriptionEntity)
    private readonly subscriptions: Repository<PushSubscriptionEntity>,
    private readonly access: AccessControl,
  ) {}

  /**
   * Creates or replaces the installation's subscription. An installation
   * registered to another user moves to the caller as a new row (new ID,
   * created now); any other installation with the same token goes, so a
   * phone never gets a push twice. `created`: new to the caller.
   */
  @Transactional()
  async set(
    installationId: string,
    request: ApiTypes.SetPushSubscriptionRequest,
    now = new Date(),
  ): Promise<{
    subscription: ApiTypes.PushSubscriptionResponse;
    created: boolean;
  }> {
    const userId = this.caller();
    const id = uuidv7();
    // One statement, so two registrations of the same installation at
    // once can't both insert.
    const rows = (await this.subscriptions.query(
      `INSERT INTO push_subscriptions
         (id, user_id, installation_id, platform, token, app_version, created_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       ON CONFLICT (installation_id) DO UPDATE SET
         id = CASE WHEN push_subscriptions.user_id = EXCLUDED.user_id
                   THEN push_subscriptions.id ELSE EXCLUDED.id END,
         created_at = CASE WHEN push_subscriptions.user_id = EXCLUDED.user_id
                   THEN push_subscriptions.created_at ELSE EXCLUDED.created_at END,
         user_id = EXCLUDED.user_id,
         platform = EXCLUDED.platform,
         token = EXCLUDED.token,
         app_version = EXCLUDED.app_version,
         last_seen_at = EXCLUDED.last_seen_at
       RETURNING id`,
      [
        id,
        userId,
        installationId,
        request.platform,
        request.token,
        request.appVersion,
        now,
      ],
    )) as { id: string }[];
    await this.subscriptions
      .createQueryBuilder()
      .delete()
      .where('token = :token AND installation_id <> :installationId', {
        token: request.token,
        installationId,
      })
      .execute();
    const entity = await this.subscriptions.findOneByOrFail({ installationId });
    return {
      subscription: this.toResponse(entity),
      created: rows[0]?.id === id,
    };
  }

  /** Removes the caller's installation; again is fine, another user's is a 404. */
  @Transactional()
  async remove(installationId: string): Promise<void> {
    const userId = this.caller();
    const entity = await this.subscriptions.findOneBy({ installationId });
    if (!entity) return;
    if (entity.userId !== userId) {
      throw new NotFoundException(`Installation ${installationId} not found`);
    }
    await this.subscriptions.delete({ id: entity.id });
  }

  async list(
    query: PageRequest,
  ): Promise<Page<ApiTypes.PushSubscriptionResponse>> {
    const page = await findPage(
      this.subscriptions,
      {
        where: { userId: this.caller() },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      query,
    );
    return mapPage(page, (entity) => this.toResponse(entity));
  }

  /** Of these users, those with a phone subscribed. */
  async subscribed(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await this.subscriptions
      .createQueryBuilder('s')
      .select('DISTINCT s.user_id', 'userId')
      .where('s.user_id IN (:...userIds)', { userIds })
      .getRawMany<{ userId: string }>();
    return new Set(rows.map((row) => row.userId));
  }

  /** A user's subscriptions as they are now, for sending (never over HTTP). */
  ofUser(userId: string): Promise<PushSubscriptionEntity[]> {
    return this.subscriptions.findBy({ userId });
  }

  /**
   * FCM said the token is dead: its subscription goes, unless the app
   * registered a new token for the installation meanwhile.
   */
  async removeDead(installationId: string, token: string): Promise<void> {
    await this.subscriptions.delete({ installationId, token });
  }

  /** The person's own token: a user's, not on anyone's behalf. */
  private caller(): string {
    const principal = this.access.principal();
    if (
      principal.subType !== 'user' ||
      principal.actor !== null ||
      principal.sessionId !== null ||
      principal.taskId !== null
    ) {
      throw new ForbiddenException(
        "Only a person's own token has push subscriptions",
      );
    }
    return principal.sub;
  }

  /** Never the token. */
  private toResponse(
    entity: PushSubscriptionEntity,
  ): ApiTypes.PushSubscriptionResponse {
    return {
      installationId: entity.installationId,
      platform: entity.platform,
      appVersion: entity.appVersion,
      createdAt: entity.createdAt.toISOString(),
      lastSeenAt: entity.lastSeenAt.toISOString(),
    };
  }
}
