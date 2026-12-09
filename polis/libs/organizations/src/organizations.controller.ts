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
  Created,
  ZodSerializerDto,
  RATE_LIMITS,
  RateLimit,
  ETag,
} from '@polis/core';

import { CreateOrganizationRequest } from './dto/create-organization.request.js';
import { ListOrganizationsQuery } from './dto/list-organizations.query.js';
import { OrganizationBySlugParams } from './dto/organization-by-slug.params.js';
import { OrganizationPage } from './dto/organization-page.response.js';
import { OrganizationParams } from './dto/organization.params.js';
import { OrganizationResponse } from './dto/organization.response.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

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
}
