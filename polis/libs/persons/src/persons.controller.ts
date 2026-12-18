import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  PlatformAccess,
  RequirePermission,
  Created,
  ZodSerializerDto,
  ETag,
} from '@polis/core';

import { InvitationRequest } from './dto/invitation.request.js';
import { InvitationResponse } from './dto/invitation.response.js';
import { ListPersonsQuery } from './dto/list-persons.query.js';
import { PersonPage } from './dto/person-page.response.js';
import { PersonInvitationParams } from './dto/person-invitation.params.js';
import { PersonParams } from './dto/person.params.js';
import { PersonRequest } from './dto/person.request.js';
import { PersonResponse } from './dto/person.response.js';
import { PersonsParams } from './dto/persons.params.js';
import { PersonsService } from './persons.service.js';

@Controller('organizations/:organizationId/persons')
export class PersonsController {
  constructor(private readonly persons: PersonsService) {}

  @Post()
  @Created()
  @RequirePermission('member:manage')
  @ZodSerializerDto(PersonResponse)
  @ETag()
  create(
    @Param() { organizationId }: PersonsParams,
    @Body() body: PersonRequest,
  ) {
    return this.persons.create(organizationId, body);
  }

  @Get()
  @RequirePermission('member:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(PersonPage)
  list(
    @Param() { organizationId }: PersonsParams,
    @Query() query: ListPersonsQuery,
  ) {
    return this.persons.list(organizationId, query);
  }

  @Get(':personId')
  @RequirePermission('member:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(PersonResponse)
  @ETag()
  findById(@Param() { organizationId, personId }: PersonParams) {
    return this.persons.findById(organizationId, personId);
  }

  @Put(':personId')
  @RequirePermission('member:manage')
  @ZodSerializerDto(PersonResponse)
  @ETag()
  update(
    @Param() { organizationId, personId }: PersonParams,
    @Body() body: PersonRequest,
  ) {
    return this.persons.update(organizationId, personId, body);
  }

  @Delete(':personId')
  @RequirePermission('member:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param() { organizationId, personId }: PersonParams) {
    return this.persons.delete(organizationId, personId);
  }

  @Post(':personId/invitation')
  @Created()
  @RequirePermission('member:manage')
  @ZodSerializerDto(InvitationResponse)
  @ETag()
  invite(
    @Param() { organizationId, personId }: PersonInvitationParams,
    @Body() body: InvitationRequest,
  ) {
    return this.persons.invite(organizationId, personId, body);
  }

  @Get(':personId/invitation')
  @RequirePermission('member:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(InvitationResponse)
  @ETag()
  invitation(@Param() { organizationId, personId }: PersonInvitationParams) {
    return this.persons.invitation(organizationId, personId);
  }

  @Post(':personId/invitation/revoke')
  @RequirePermission('member:manage')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(InvitationResponse)
  @ETag()
  revokeInvitation(
    @Param() { organizationId, personId }: PersonInvitationParams,
  ) {
    return this.persons.revokeInvitation(organizationId, personId);
  }
}
