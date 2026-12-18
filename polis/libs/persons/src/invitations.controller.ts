import { Controller, Get, Param, Query } from '@nestjs/common';

import {
  PlatformAccess,
  RequirePermission,
  ZodSerializerDto,
} from '@polis/core';

import { InvitationPage } from './dto/invitation-page.response.js';
import { InvitationsParams } from './dto/invitations.params.js';
import { ListInvitationsQuery } from './dto/list-invitations.query.js';
import { PersonInvitationsService } from './person-invitations.service.js';

@Controller('organizations/:organizationId/invitations')
export class InvitationsController {
  constructor(private readonly invitations: PersonInvitationsService) {}

  @Get()
  @RequirePermission('member:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(InvitationPage)
  list(
    @Param() { organizationId }: InvitationsParams,
    @Query() query: ListInvitationsQuery,
  ) {
    return this.invitations.list(organizationId, query);
  }
}
