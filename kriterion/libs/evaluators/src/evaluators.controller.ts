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

import { CreateEvaluatorRequest } from './dto/create-evaluator.request.js';
import { EvaluatorPage } from './dto/evaluator-page.response.js';
import { EvaluatorParams } from './dto/evaluator.params.js';
import { EvaluatorResponse } from './dto/evaluator.response.js';
import { EvaluatorsParams } from './dto/evaluators.params.js';
import { ListEvaluatorsQuery } from './dto/list-evaluators.query.js';
import { UpdateEvaluatorRequest } from './dto/update-evaluator.request.js';
import { EvaluatorsService } from './evaluators.service.js';

@Controller('organizations/:organizationId/evaluators')
export class EvaluatorsController {
  constructor(private readonly evaluators: EvaluatorsService) {}

  @Post()
  @Created()
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(EvaluatorResponse)
  @ETag()
  create(
    @Param() { organizationId }: EvaluatorsParams,
    @Body() body: CreateEvaluatorRequest,
  ) {
    return this.evaluators.create(organizationId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(EvaluatorPage)
  list(
    @Param() { organizationId }: EvaluatorsParams,
    @Query() query: ListEvaluatorsQuery,
  ) {
    return this.evaluators.list(organizationId, query);
  }

  @Get(':evaluatorId')
  @RequirePermission('org:read')
  // Hephaestus reads the published version to pin it on a task.
  @PlatformAccess('platform:read')
  @ZodSerializerDto(EvaluatorResponse)
  @ETag()
  findById(@Param() { organizationId, evaluatorId }: EvaluatorParams) {
    return this.evaluators.findById(organizationId, evaluatorId);
  }

  @Put(':evaluatorId')
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(EvaluatorResponse)
  @ETag()
  update(
    @Param() { organizationId, evaluatorId }: EvaluatorParams,
    @Body() body: UpdateEvaluatorRequest,
  ) {
    return this.evaluators.update(organizationId, evaluatorId, body);
  }

  @Post(':evaluatorId/archive')
  @RequirePermission('org:evaluator:write')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(EvaluatorResponse)
  @ETag()
  archive(@Param() { organizationId, evaluatorId }: EvaluatorParams) {
    return this.evaluators.archive(organizationId, evaluatorId);
  }
}
