import { Injectable } from '@nestjs/common';

import { zNotificationType, type ApiTypes } from '@kerykes/core';

import type {
  EmailDeliveryChoice,
  NotificationPreferenceEntity,
  NotificationType,
  PushDeliveryChoice,
} from './notification.entities.js';

export const DEFAULT_DIGEST_HOUR = 8;
export const DEFAULT_TIME_ZONE = 'UTC';

/** What `default` means for a type: whether Aether-os's rules email it. */
export const defaultDelivery = (type: NotificationType): 'immediate' | 'off' =>
  type === 'task_succeeded' ? 'off' : 'immediate';

/**
 * The types pushed at once by default: what needs the person soon
 * (../docs/push.md, Push as a channel). The rest wait for the inbox or email.
 */
export const PUSHED_BY_DEFAULT: ReadonlySet<NotificationType> = new Set([
  'review_requested',
  'workflow_approval_requested',
  'plan_review_requested',
  'task_failed',
  'work_assigned',
  'work_review_requested',
]);

/** What `default` means for a type's pushes. */
export const defaultPush = (type: NotificationType): 'immediate' | 'off' =>
  PUSHED_BY_DEFAULT.has(type) ? 'immediate' : 'off';

/** Notification preferences, entity ↔ response. */
@Injectable()
export class PreferencesMapper {
  toResponse(
    entity: NotificationPreferenceEntity | null,
  ): ApiTypes.NotificationPreferences {
    return {
      email: zNotificationType.options.map((type) => ({
        type,
        delivery: entity?.email[type] ?? 'default',
        defaultDelivery: defaultDelivery(type),
      })),
      push: zNotificationType.options.map((type) => ({
        type,
        delivery: entity?.push?.[type] ?? 'default',
        defaultDelivery: defaultPush(type),
      })),
      digestHour: entity?.digestHour ?? DEFAULT_DIGEST_HOUR,
      timeZone: entity?.timeZone ?? DEFAULT_TIME_ZONE,
      updatedAt: entity?.updatedAt.toISOString() ?? null,
    };
  }

  /** The request's choices: `default` is left out. */
  choicesOf(
    request: ApiTypes.SetNotificationPreferencesRequest,
  ): Partial<Record<NotificationType, EmailDeliveryChoice>> {
    const email: Partial<Record<NotificationType, EmailDeliveryChoice>> = {};
    for (const { type, delivery } of request.email) {
      if (delivery !== 'default') email[type] = delivery;
    }
    return email;
  }

  /** The request's push choices, `default` left out; null when it gave none. */
  pushChoicesOf(
    request: ApiTypes.SetNotificationPreferencesRequest,
  ): Partial<Record<NotificationType, PushDeliveryChoice>> | null {
    if (!request.push) return null;
    const push: Partial<Record<NotificationType, PushDeliveryChoice>> = {};
    for (const { type, delivery } of request.push) {
      if (delivery !== 'default') push[type] = delivery;
    }
    return push;
  }
}
