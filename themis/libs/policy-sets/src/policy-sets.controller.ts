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
  ETag,
} from '@themis/core';

import { CreatePolicySetRequest } from './dto/create-policy-set.request.js';
import { ListPolicySetsQuery } from './dto/list-policy-sets.query.js';
import { PolicySetPage } from './dto/policy-set-page.response.js';
import { PolicySetParams } from './dto/policy-set.params.js';
import { PolicySetResponse } from './dto/policy-set.response.js';
import { PolicySetsParams } from './dto/policy-sets.params.js';
import { UpdatePolicySetRequest } from './dto/update-policy-set.request.js';
import { PolicySetsService } from './policy-sets.service.js';

/**
 * Every route needs `org:read`; what a set's scope needs on top of it
 * (writing, a project) is `PolicySetsService`'s check.
 */
@Controller('organizations/:organizationId/policy-sets')
export class PolicySetsController {
  constructor(private readonly sets: PolicySetsService) {}

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetResponse)
  @ETag()
  create(
    @Param() { organizationId }: PolicySetsParams,
    @Body() body: CreatePolicySetRequest,
  ) {
    return this.sets.create(organizationId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetPage)
  list(
    @Param() { organizationId }: PolicySetsParams,
    @Query() query: ListPolicySetsQuery,
  ) {
    return this.sets.list(organizationId, query);
  }

  @Get(':policySetId')
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetResponse)
  @ETag()
  findById(@Param() { organizationId, policySetId }: PolicySetParams) {
    return this.sets.findById(organizationId, policySetId);
  }

  @Put(':policySetId')
  @RequirePermission('org:read')
  @ZodSerializerDto(PolicySetResponse)
  @ETag()
  update(
    @Param() { organizationId, policySetId }: PolicySetParams,
    @Body() body: UpdatePolicySetRequest,
  ) {
    return this.sets.update(organizationId, policySetId, body);
  }

  @Post(':policySetId/archive')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(PolicySetResponse)
  @ETag()
  archive(@Param() { organizationId, policySetId }: PolicySetParams) {
    return this.sets.archive(organizationId, policySetId);
  }
}
