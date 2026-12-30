import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import { AccessControl, Transactional, type ApiTypes } from '@kerykes/core';

import { isTimeZone, nextDigestAt } from './digest-time.js';
import {
  NotificationPreferenceEntity,
  type NotificationType,
} from './notification.entities.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';
import {
  DEFAULT_DIGEST_HOUR,
  DEFAULT_TIME_ZONE,
  PreferencesMapper,
} from './preferences.mapper.js';

/** How one recipient gets one notification's email. */
export type EmailPlan =
  { kind: 'immediate' } | { kind: 'digest'; at: Date } | { kind: 'off' };

/**
 * Users' notification preferences (docs/notifications.md, Preferences):
 * the caller's own, per organization, and how a recipient gets an email.
 */
@Injectable()
export class PreferencesService {
  constructor(
    @InjectRepository(NotificationPreferenceEntity)
    private readonly preferences: Repository<NotificationPreferenceEntity>,
    private readonly mapper: PreferencesMapper,
    private readonly access: AccessControl,
    private readonly subscriptions: PushSubscriptionsService,
  ) {}

  async get(organizationId: string): Promise<ApiTypes.NotificationPreferences> {
    const userId = this.caller();
    return this.mapper.toResponse(
      await this.preferences.findOneBy({ organizationId, userId }),
    );
  }

  @Transactional()
  async set(
    organizationId: string,
    request: ApiTypes.SetNotificationPreferencesRequest,
  ): Promise<ApiTypes.NotificationPreferences> {
    const userId = this.caller();
    for (const choices of [request.email, request.push ?? []]) {
      const types = choices.map((choice) => choice.type);
      if (new Set(types).size !== types.length) {
        throw new BadRequestException('Each type may be given only once');
      }
    }
    const timeZone = request.timeZone ?? DEFAULT_TIME_ZONE;
    if (!isTimeZone(timeZone)) {
      throw new BadRequestException(`Unknown time zone ${timeZone}`);
    }
    // Push choices left out keep what was set: clients that set only email
    // change nothing else.
    const push =
      this.mapper.pushChoicesOf(request) ??
      (await this.preferences.findOneBy({ organizationId, userId }))?.push ??
      {};
    const entity = this.preferences.create({
      organizationId,
      userId,
      email: this.mapper.choicesOf(request),
      push,
      digestHour: request.digestHour ?? DEFAULT_DIGEST_HOUR,
      timeZone,
      updatedAt: new Date(),
    });
    await this.preferences.save(entity);
    return this.mapper.toResponse(entity);
  }

  /**
   * How each recipient gets a notification's email: their choice for its
   * type, else Aether-os's (`ruleEmails`, the plan's). A digest is due at
   * their next digest hour.
   */
  async emailPlans(
    organizationId: string,
    recipients: string[],
    type: NotificationType,
    ruleEmails: boolean,
    now: Date,
  ): Promise<Map<string, EmailPlan>> {
    const found = recipients.length
      ? await this.preferences.findBy({
          organizationId,
          userId: In(recipients),
        })
      : [];
    const byUser = new Map(found.map((row) => [row.userId, row]));
    const plans = new Map<string, EmailPlan>();
    for (const recipient of recipients) {
      const row = byUser.get(recipient);
      const choice = row?.email[type] ?? (ruleEmails ? 'immediate' : 'off');
      plans.set(
        recipient,
        choice === 'digest'
          ? {
              kind: 'digest',
              at: nextDigestAt(
                now,
                row?.digestHour ?? DEFAULT_DIGEST_HOUR,
                row?.timeZone ?? DEFAULT_TIME_ZONE,
              ),
            }
          : { kind: choice },
      );
    }
    return plans;
  }

  /**
   * The recipients to push a notification of this type to: those with a
   * phone subscribed (nothing is recorded for the rest), by their choice,
   * else Aether-os's (`rulePushes`: the type's default, narrowed by the
   * rule, as work is only pushed to whoever is responsible or reviews).
   */
  async pushRecipients(
    organizationId: string,
    recipients: string[],
    type: NotificationType,
    rulePushes: boolean,
  ): Promise<Set<string>> {
    const subscribed = await this.subscriptions.subscribed(recipients);
    recipients = recipients.filter((recipient) => subscribed.has(recipient));
    const found = recipients.length
      ? await this.preferences.findBy({
          organizationId,
          userId: In(recipients),
        })
      : [];
    const byUser = new Map(found.map((row) => [row.userId, row]));
    return new Set(
      recipients.filter(
        (recipient) =>
          (byUser.get(recipient)?.push?.[type] ??
            (rulePushes ? 'immediate' : 'off')) === 'immediate',
      ),
    );
  }

  private caller(): string {
    const principal = this.access.principal();
    if (principal.subType !== 'user') {
      throw new ForbiddenException('Only users have notification preferences');
    }
    return principal.sub;
  }
}
