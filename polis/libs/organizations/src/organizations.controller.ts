import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import {
  Authenticated,
  PlatformAccess,
  RequirePermission,
  RequireRecentSignIn,
  Created,
  ZodSerializerDto,
  RATE_LIMITS,
  RateLimit,
  ETag,
} from '@polis/core';

import { CreateOrganizationRequest } from './dto/create-organization.request.js';
import { DeleteOrganizationRequest } from './dto/delete-organization.request.js';
import { OrganizationDeletionResponse } from './dto/organization-deletion.response.js';
import { OrganizationDeletionService } from './organization-deletion.service.js';
import { ListOrganizationsQuery } from './dto/list-organizations.query.js';
import { OrganizationBySlugParams } from './dto/organization-by-slug.params.js';
import { OrganizationPage } from './dto/organization-page.response.js';
import { OrganizationParams } from './dto/organization.params.js';
import { OrganizationResponse } from './dto/organization.response.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly deletions: OrganizationDeletionService,
  ) {}

  @Post()
  @RateLimit(...RATE_LIMITS.organizationsCreate)
  @Created()
  @Authenticated()
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  create(@Body() body: CreateOrganizationRequest) {
    return this.organizations.create(body);
  }

  @Get()
  @PlatformAccess('platform:read')
  @ZodSerializerDto(OrganizationPage)
  list(@Query() query: ListOrganizationsQuery) {
    return this.organizations.list(query);
  }

  @Get('by-slug/:slug')
  @Authenticated()
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  findBySlug(@Param() { slug }: OrganizationBySlugParams) {
    return this.organizations.findBySlug(slug);
  }

  @Get(':organizationId')
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  findById(@Param() { organizationId }: OrganizationParams) {
    return this.organizations.findById(organizationId);
  }

  @Post(':organizationId/suspend')
  @PlatformAccess('platform:manage')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  suspend(@Param() { organizationId }: OrganizationParams) {
    return this.organizations.suspend(organizationId);
  }

  @Post(':organizationId/activate')
  @PlatformAccess('platform:manage')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  activate(@Param() { organizationId }: OrganizationParams) {
    return this.organizations.activate(organizationId);
  }

  /**
   * docs/deletion.md: the grace period starts; owners who are people, who
   * signed in within 5 minutes (docs/mfa.md, Fresh sign-in).
   */
  @Post(':organizationId/delete')
  @RequirePermission('org:delete')
  @RequireRecentSignIn(300)
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  delete(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: DeleteOrganizationRequest,
  ) {
    return this.deletions.request(organizationId, body);
  }

  @Post(':organizationId/cancel-deletion')
  @RequirePermission('org:delete')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OrganizationResponse)
  @ETag()
  cancelDeletion(@Param() { organizationId }: OrganizationParams) {
    return this.deletions.cancel(organizationId);
  }

  @Get(':organizationId/deletion')
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(OrganizationDeletionResponse)
  deletion(@Param() { organizationId }: OrganizationParams) {
    return this.deletions.deletion(organizationId);
  }
}
