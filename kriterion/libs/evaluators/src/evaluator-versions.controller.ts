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
  PlatformAccess,
  RequirePermission,
  ZodSerializerDto,
  ETag,
} from '@kriterion/core';

import { EvaluatorParams } from './dto/evaluator.params.js';
import { EvaluatorVersionPage } from './dto/evaluator-version-page.response.js';
import { EvaluatorVersionParams } from './dto/evaluator-version.params.js';
import { EvaluatorVersionRequest } from './dto/evaluator-version.request.js';
import { EvaluatorVersionResponse } from './dto/evaluator-version.response.js';
import { ListEvaluatorVersionsQuery } from './dto/list-evaluator-versions.query.js';
import { EvaluatorVersionsService } from './evaluator-versions.service.js';

@Controller('organizations/:organizationId/evaluators/:evaluatorId/versions')
export class EvaluatorVersionsController {
  constructor(private readonly versions: EvaluatorVersionsService) {}

  @Post()
  @Created()
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(EvaluatorVersionResponse)
  @ETag('revision')
  create(
    @Param() { organizationId, evaluatorId }: EvaluatorParams,
    @Body() body: EvaluatorVersionRequest,
  ) {
    return this.versions.create(organizationId, evaluatorId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(EvaluatorVersionPage)
  list(
    @Param() { organizationId, evaluatorId }: EvaluatorParams,
    @Query() query: ListEvaluatorVersionsQuery,
  ) {
    return this.versions.list(organizationId, evaluatorId, query);
  }

  @Get(':versionId')
  @RequirePermission('org:read')
  // Hephaestus checks a version a criterion names before pinning it.
  @PlatformAccess('platform:read')
  @ZodSerializerDto(EvaluatorVersionResponse)
  @ETag('revision')
  findById(
    @Param() { organizationId, evaluatorId, versionId }: EvaluatorVersionParams,
  ) {
    return this.versions.findById(organizationId, evaluatorId, versionId);
  }

  @Put(':versionId')
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(EvaluatorVersionResponse)
  @ETag('revision')
  update(
    @Param() { organizationId, evaluatorId, versionId }: EvaluatorVersionParams,
    @Body() body: EvaluatorVersionRequest,
  ) {
    return this.versions.update(organizationId, evaluatorId, versionId, body);
  }

  @Post(':versionId/publish')
  @RequirePermission('org:evaluator:write')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(EvaluatorVersionResponse)
  @ETag('revision')
  publish(
    @Param() { organizationId, evaluatorId, versionId }: EvaluatorVersionParams,
  ) {
    return this.versions.publish(organizationId, evaluatorId, versionId);
  }

  @Post(':versionId/deprecate')
  @RequirePermission('org:evaluator:write')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(EvaluatorVersionResponse)
  @ETag('revision')
  deprecate(
    @Param() { organizationId, evaluatorId, versionId }: EvaluatorVersionParams,
  ) {
    return this.versions.deprecate(organizationId, evaluatorId, versionId);
  }
}
