import { Injectable } from '@nestjs/common';

import { zNotificationType, type ApiTypes } from '@kerykes/core';

import type {
  EmailDeliveryChoice,
  NotificationPreferenceEntity,
  NotificationType,
} from './notification.entities.js';

export const DEFAULT_DIGEST_HOUR = 8;
export const DEFAULT_TIME_ZONE = 'UTC';

/** What `default` means for a type: whether Aether-os's rules email it. */
export const defaultDelivery = (type: NotificationType): 'immediate' | 'off' =>
  type === 'task_succeeded' ? 'off' : 'immediate';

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
}
