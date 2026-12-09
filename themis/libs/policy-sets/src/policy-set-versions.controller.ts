import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  RequirePermission,
  ZodSerializerDto,
  RATE_LIMITS,
  RateLimit,
  ETag,
} from '@themis/core';

import { ListPolicySetVersionsQuery } from './dto/list-policy-set-versions.query.js';
import { PolicyCheckResponse } from './dto/policy-check.response.js';
import { PolicySetVersionPage } from './dto/policy-set-version-page.response.js';
import { PolicySetVersionParams } from './dto/policy-set-version.params.js';
import { PolicySetVersionRequest } from './dto/policy-set-version.request.js';
import { PolicySetVersionResponse } from './dto/policy-set-version.response.js';
import { PolicySetParams } from './dto/policy-set.params.js';
import { PolicySetVersionsService } from './policy-set-versions.service.js';

/** As `PolicySetsController`: `org:read` here, the set's scope's in the service. */
@Controller('organizations/:organizationId/policy-sets/:policySetId/versions')
export class PolicySetVersionsController {
  constructor(private readonly versions: PolicySetVersionsService) {}

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetVersionResponse)
  @ETag('revision')
  create(
    @Param() { organizationId, policySetId }: PolicySetParams,
    @Body() body: PolicySetVersionRequest,
  ) {
    return this.versions.create(organizationId, policySetId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetVersionPage)
  list(
    @Param() { organizationId, policySetId }: PolicySetParams,
    @Query() query: ListPolicySetVersionsQuery,
  ) {
    return this.versions.list(organizationId, policySetId, query);
  }

  @Get(':versionId')
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetVersionResponse)
  @ETag('revision')
  findById(
    @Param() { organizationId, policySetId, versionId }: PolicySetVersionParams,
  ) {
    return this.versions.findById(organizationId, policySetId, versionId);
  }

  @Put(':versionId')
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetVersionResponse)
  @ETag('revision')
  update(
    @Param() { organizationId, policySetId, versionId }: PolicySetVersionParams,
    @Body() body: PolicySetVersionRequest,
  ) {
    return this.versions.update(organizationId, policySetId, versionId, body);
  }

  @Post(':versionId/check')
  @RateLimit(...RATE_LIMITS.versionChecks)
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(PolicyCheckResponse)
  check(
    @Param() { organizationId, policySetId, versionId }: PolicySetVersionParams,
  ) {
    return this.versions.check(organizationId, policySetId, versionId);
  }

  @Post(':versionId/publish')
  @RateLimit(...RATE_LIMITS.versionChecks)
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(PolicySetVersionResponse)
  @ETag('revision')
  publish(
    @Param() { organizationId, policySetId, versionId }: PolicySetVersionParams,
  ) {
    return this.versions.publish(organizationId, policySetId, versionId);
  }

  @Post(':versionId/deprecate')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(PolicySetVersionResponse)
  @ETag('revision')
  deprecate(
    @Param() { organizationId, policySetId, versionId }: PolicySetVersionParams,
  ) {
    return this.versions.deprecate(organizationId, policySetId, versionId);
  }
}
