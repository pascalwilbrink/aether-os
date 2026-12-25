import {
  createZodDto,
  zGetNotificationPreferencesPath,
  zNotificationPreferences,
  zSetNotificationPreferencesRequest,
} from '@kerykes/core';

/** `:organizationId`. */
export class PreferencesParams extends createZodDto(
  zGetNotificationPreferencesPath,
) {}
export class SetNotificationPreferencesRequest extends createZodDto(
  zSetNotificationPreferencesRequest,
) {}
export class NotificationPreferences extends createZodDto(
  zNotificationPreferences,
) {}
