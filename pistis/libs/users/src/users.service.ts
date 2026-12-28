import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, type Repository } from 'typeorm';

import {
  findPage,
  mapPage,
  PistisEvents,
  Transactional,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@pistis/core';

import type { UpdateUserRequest } from './dto/update-user.request.js';
import type { UserResponse } from './dto/user.response.js';
import {
  nextUserStatus,
  userCanSignIn,
  type UserAction,
} from './user-transitions.js';
import { UserEntity } from './user.entity.js';
import { UserMapper, type NewUser } from './user.mapper.js';
import { UserDisabledError } from './users.errors.js';
import { VerifiedEmails } from './verified-emails.js';

/** How many users one transaction of `announce` publishes. */
const ANNOUNCE_BATCH = 500;

/**
 * Users: their profile and status. Linked identities: `UserProvidersService`.
 * Every change other services hear of bumps `version` and publishes the
 * user's state (`user.created`, `.updated`, `.disabled`, `.enabled`) to the
 * outbox in the same transaction.
 */
/** A user as the API answers, with whether their address is verified. */
export type VerifiedUser = UserResponse & { emailVerified: boolean };

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    private readonly mapper: UserMapper,
    private readonly events: PistisEvents,
    private readonly verifiedEmails: VerifiedEmails,
  ) {}

  /**
   * A new user without identities; `AccountsService` links the first one.
   * `user.created` goes to the outbox in the same transaction, so other
   * services (Polis) learn of every user that exists.
   */
  @Transactional()
  async create(user: NewUser): Promise<UserResponse> {
    const entity = this.mapper.toEntity(user, new Date());
    await this.users.insert(entity);
    await this.publish('user.created', entity);

    return this.mapper.toResponse(entity);
  }

  /** Whether anyone can sign in as themselves (the root account's guard). */
  async hasActiveUser(): Promise<boolean> {
    return this.users.exists({ where: { status: 'active' } });
  }

  async list(page: PageRequest): Promise<Page<UserResponse>> {
    const entities = await findPage(
      this.users,
      { where: {}, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  /** The users with these IDs that exist, in no particular order. */
  async findByIds(userIds: string[]): Promise<UserResponse[]> {
    if (userIds.length === 0) {
      return [];
    }
    const entities = await this.users.findBy({ id: In(userIds) });

    return entities.map((entity) => this.mapper.toResponse(entity));
  }

  async findById(userId: string): Promise<UserResponse> {
    return this.mapper.toResponse(await this.load(userId));
  }

  /** A user with whether their address is verified (not in the API's answer). */
  async findWithVerification(userId: string): Promise<VerifiedUser> {
    const entity = await this.load(userId);
    return Object.assign(this.mapper.toResponse(entity), {
      emailVerified: entity.emailVerified,
    });
  }

  @Transactional()
  async update(userId: string, dto: UpdateUserRequest): Promise<UserResponse> {
    const entity = await this.loadLiving(userId);
    assertIfMatch(entity.version, `User ${userId}`);
    const before = {
      displayName: entity.displayName,
      email: entity.email,
      emailVerified: entity.emailVerified,
    };
    this.mapper.applyTo(entity, dto, new Date());
    entity.emailVerified = await this.verifiedEmails.isVerified(
      entity.id,
      entity.email,
    );
    if (
      before.displayName === entity.displayName &&
      before.email === entity.email &&
      before.emailVerified === entity.emailVerified
    ) {
      // Nothing changed: no new version, no event.
      return this.mapper.toResponse(await this.load(userId));
    }
    entity.version += 1;
    await this.users.save(entity);
    await this.publish('user.updated', entity);

    return this.mapper.toResponse(entity);
  }

  /**
   * Publishes every user's current state as `user.updated`, at their
   * current version (the backfill: `POST /v1/users/announce`). In batches,
   * each its own transaction; how many were published.
   */
  async announce(): Promise<number> {
    let announced = 0;
    let after: string | null = null;
    for (;;) {
      const batch = await this.announceBatch(after);
      announced += batch.count;
      if (!batch.last) {
        return announced;
      }
      after = batch.last;
    }
  }

  @Transactional()
  private async announceBatch(
    after: string | null,
  ): Promise<{ count: number; last: string | null }> {
    const entities = await this.users.find({
      where: after ? { id: MoreThan(after) } : {},
      order: { id: 'ASC' },
      take: ANNOUNCE_BATCH,
    });
    for (const entity of entities) {
      await this.publish(
        entity.status === 'deleted' ? 'user.deleted' : 'user.updated',
        entity,
      );
    }
    return {
      count: entities.length,
      last:
        entities.length === ANNOUNCE_BATCH
          ? entities[entities.length - 1].id
          : null,
    };
  }

  disable(userId: string): Promise<UserResponse> {
    return this.apply(userId, 'disable');
  }

  enable(userId: string): Promise<UserResponse> {
    return this.apply(userId, 'enable');
  }

  /**
   * Erases the user (`docs/deletion.md`): keeps a tombstone (`deleted`,
   * `deletedAt`; the display name and address cleared) so the `sub` is
   * never issued again, and publishes `user.deleted` (the ID only). Their
   * identities, links and sessions are `AccountErasureService`'s, in the
   * same transaction. False when they were erased already.
   */
  @Transactional()
  async erase(userId: string, now: Date): Promise<boolean> {
    const entity = await this.load(userId, true);
    if (entity.status === 'deleted') {
      return false;
    }
    entity.status = 'deleted';
    entity.displayName = '';
    entity.email = null;
    entity.emailVerified = false;
    entity.mfaEnabled = false;
    entity.deletedAt = now;
    entity.updatedAt = now;
    entity.version += 1;
    await this.users.save(entity);
    await this.publish('user.deleted', entity);
    return true;
  }

  /**
   * Locks the user row until the caller's transaction ends, so changes to
   * the user's identities (linking, unlinking the last one) take turns.
   * 404 unless the user exists.
   */
  @Transactional()
  async lock(userId: string): Promise<void> {
    await this.load(userId, true);
  }

  /**
   * Works out again whether the user's address is verified, after their
   * identities changed (linked, unlinked, a sign-in reporting a new
   * address): a change is a new version and `user.updated`. In the
   * caller's transaction.
   */
  @Transactional()
  async refreshEmailVerified(userId: string): Promise<void> {
    const entity = await this.load(userId, true);
    const verified = await this.verifiedEmails.isVerified(
      entity.id,
      entity.email,
    );
    if (verified === entity.emailVerified) {
      return;
    }
    entity.emailVerified = verified;
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.users.save(entity);
    await this.publish('user.updated', entity);
  }

  /**
   * Records whether the user has a second factor (`docs/mfa.md`), in the
   * caller's transaction (the factors'): a change is a new version and
   * `user.updated`.
   */
  @Transactional()
  async setMfaEnabled(userId: string, enabled: boolean): Promise<void> {
    const entity = await this.loadLiving(userId);
    if (entity.mfaEnabled === enabled) {
      return;
    }
    entity.mfaEnabled = enabled;
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.users.save(entity);
    await this.publish('user.updated', entity);
  }

  /** Records a sign-in; `USER_DISABLED` for a disabled user. */
  @Transactional()
  async recordSignIn(userId: string, now: Date): Promise<UserResponse> {
    const entity = await this.load(userId, true);
    if (!userCanSignIn(entity.status)) {
      throw new UserDisabledError(userId);
    }
    entity.lastSignInAt = now;
    await this.users.save(entity);

    return this.mapper.toResponse(entity);
  }

  @Transactional()
  private async apply(
    userId: string,
    action: UserAction,
  ): Promise<UserResponse> {
    const entity = await this.loadLiving(userId);
    assertIfMatch(entity.version, `User ${userId}`);
    const next = nextUserStatus(entity.status, action);
    if (next !== entity.status) {
      entity.status = next;
      entity.updatedAt = new Date();
      entity.version += 1;
      await this.users.save(entity);
      await this.publish(
        next === 'disabled' ? 'user.disabled' : 'user.enabled',
        entity,
      );
    }

    return this.mapper.toResponse(entity);
  }

  /**
   * One of the user's events, with their whole current state (a snapshot)
   * at their version, in the caller's transaction (the outbox).
   */
  private async publish(
    eventType:
      | 'user.created'
      | 'user.updated'
      | 'user.disabled'
      | 'user.enabled'
      | 'user.deleted',
    entity: UserEntity,
  ): Promise<void> {
    if (eventType === 'user.deleted' || entity.status === 'deleted') {
      // No name or address: the tombstone's ID only.
      await this.events.emit({
        eventType: 'user.deleted',
        aggregateId: entity.id,
        aggregateVersion: entity.version,
        payload: { userId: entity.id },
      });
      return;
    }
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      payload: {
        userId: entity.id,
        displayName: entity.displayName,
        email: entity.email,
        status: entity.status,
        emailVerified: entity.emailVerified,
        mfaEnabled: entity.mfaEnabled,
      },
    });
  }

  /** The user, locked, for a change: 404 once their account was erased. */
  private async loadLiving(userId: string): Promise<UserEntity> {
    const entity = await this.load(userId, true);
    if (entity.status === 'deleted') {
      throw new NotFoundException(`User ${userId} was deleted`);
    }
    return entity;
  }

  private async load(userId: string, forUpdate = false): Promise<UserEntity> {
    const entity = await this.users.findOne({
      where: { id: userId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`User ${userId} not found`);
    }

    return entity;
  }
}
