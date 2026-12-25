import { Body, Controller, Get, Param, Put } from '@nestjs/common';

import { RequirePermission, ZodSerializerDto } from '@kerykes/core';

import {
  NotificationPreferences,
  PreferencesParams,
  SetNotificationPreferencesRequest,
} from './dto/preferences.dto.js';
import { PreferencesService } from './preferences.service.js';

/** The caller's own notification preferences in the token's organization. */
@Controller('organizations/:organizationId/notification-preferences')
@RequirePermission('org:read')
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  @ZodSerializerDto(NotificationPreferences)
  get(@Param() { organizationId }: PreferencesParams) {
    return this.preferences.get(organizationId);
  }

  @Put()
  @ZodSerializerDto(NotificationPreferences)
  set(
    @Param() { organizationId }: PreferencesParams,
    @Body() body: SetNotificationPreferencesRequest,
  ) {
    return this.preferences.set(organizationId, body);
  }
}
