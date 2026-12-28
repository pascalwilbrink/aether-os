import { Body, Controller, Get, Param, Put } from '@nestjs/common';

import { ETag, RequirePermission, ZodSerializerDto } from '@synaxis/core';

import {
  MeetingSettingsRequest,
  MeetingSettingsResponse,
  SettingsParams,
} from './dto/meeting.dto.js';
import { MeetingSettingsService } from './meeting-settings.service.js';

/** The organization's meeting settings (docs/synaxis.md, Settings). */
@Controller('organizations/:organizationId/meeting-settings')
export class MeetingSettingsController {
  constructor(private readonly settings: MeetingSettingsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingSettingsResponse)
  @ETag()
  get(@Param() { organizationId }: SettingsParams) {
    return this.settings.get(organizationId);
  }

  @Put()
  @RequirePermission('org:meeting:settings')
  @ZodSerializerDto(MeetingSettingsResponse)
  @ETag()
  update(
    @Param() { organizationId }: SettingsParams,
    @Body() body: MeetingSettingsRequest,
  ) {
    return this.settings.update(organizationId, body);
  }
}
