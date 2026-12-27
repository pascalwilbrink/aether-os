import { Body, Controller, Get, Param, Put } from '@nestjs/common';

import {
  ETag,
  PlatformAccess,
  RequirePermission,
  ZodSerializerDto,
} from '@polis/core';

import { InvitationSettingsRequest } from './dto/invitation-settings.request.js';
import { SecuritySettingsRequest } from './dto/security-settings.request.js';
import { OrganizationSettingsResponse } from './dto/organization-settings.response.js';
import { OrganizationParams } from './dto/organization.params.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('organizations/:organizationId/settings')
export class OrganizationSettingsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(OrganizationSettingsResponse)
  @ETag()
  settings(@Param() { organizationId }: OrganizationParams) {
    return this.organizations.settings(organizationId);
  }

  @Put('invitations')
  @RequirePermission('org:manage')
  @ZodSerializerDto(OrganizationSettingsResponse)
  @ETag()
  updateInvitations(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: InvitationSettingsRequest,
  ) {
    return this.organizations.updateInvitationSettings(organizationId, body);
  }

  @Put('security')
  @RequirePermission('org:manage')
  @ZodSerializerDto(OrganizationSettingsResponse)
  @ETag()
  updateSecurity(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: SecuritySettingsRequest,
  ) {
    return this.organizations.updateSecuritySettings(organizationId, body);
  }
}
