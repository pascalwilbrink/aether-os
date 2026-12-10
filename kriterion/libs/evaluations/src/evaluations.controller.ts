import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  FieldErrorCode,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
} from '@kriterion/core';

import { EvaluationPage } from './dto/evaluation-page.response.js';
import { EvaluationResultPage } from './dto/evaluation-result-page.response.js';
import { EvaluationParams } from './dto/evaluation.params.js';
import { EvaluationRequest } from './dto/evaluation.request.js';
import { EvaluationResponse } from './dto/evaluation.response.js';
import { EvaluationUsageResponse } from './dto/evaluation-usage.response.js';
import { EvaluationsParams } from './dto/evaluations.params.js';
import { ListEvaluationResultsQuery } from './dto/list-evaluation-results.query.js';
import { ListEvaluationsQuery } from './dto/list-evaluations.query.js';
import { EvaluationCancellations } from './evaluation-cancellations.js';
import { EvaluationCosts } from './evaluation-costs.js';
import { EvaluationsService } from './evaluations.service.js';

const IN_PROJECT = { project: 'projectId' };

@Controller('organizations/:organizationId/projects/:projectId/evaluations')
export class EvaluationsController {
  constructor(
    private readonly evaluations: EvaluationsService,
    private readonly cancellations: EvaluationCancellations,
    private readonly costs: EvaluationCosts,
  ) {}

  /** 201 for a new evaluation, 200 for the one this `Idempotency-Key` started. */
  @Post()
  @RateLimit(...RATE_LIMITS.evaluate)
  @Created()
  @RequirePermission('task:create', IN_PROJECT)
  @ZodSerializerDto(EvaluationResponse)
  async create(
    @Param() { organizationId, projectId }: EvaluationsParams,
    @Body() body: EvaluationRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!idempotencyKey || idempotencyKey.length > 200) {
      throw new ValidationProblemException([
        {
          pointer: null,
          parameter: 'Idempotency-Key',
          code: idempotencyKey
            ? FieldErrorCode.INVALID
            : FieldErrorCode.REQUIRED,
          detail:
            'An Idempotency-Key header of 1 to 200 characters is required.',
        },
      ]);
    }
    const { evaluation, created } = await this.evaluations.start(
      organizationId,
      projectId,
      body,
      idempotencyKey,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return evaluation;
  }

  @Get()
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationPage)
  list(
    @Param() { organizationId, projectId }: EvaluationsParams,
    @Query() query: ListEvaluationsQuery,
  ) {
    return this.evaluations.list(organizationId, projectId, query);
  }

  @Get(':evaluationId')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationResponse)
  findById(
    @Param() { organizationId, projectId, evaluationId }: EvaluationParams,
  ) {
    return this.evaluations.findById(organizationId, projectId, evaluationId);
  }

  @Post(':evaluationId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('task:cancel', IN_PROJECT)
  @ZodSerializerDto(EvaluationResponse)
  cancel(
    @Param() { organizationId, projectId, evaluationId }: EvaluationParams,
  ) {
    return this.cancellations.cancel(organizationId, projectId, evaluationId);
  }

  @Get(':evaluationId/usage')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationUsageResponse)
  usage(
    @Param() { organizationId, projectId, evaluationId }: EvaluationParams,
  ) {
    return this.costs.usageOf(organizationId, projectId, evaluationId);
  }

  @Get(':evaluationId/results')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationResultPage)
  results(
    @Param() { organizationId, projectId, evaluationId }: EvaluationParams,
    @Query() query: ListEvaluationResultsQuery,
  ) {
    return this.evaluations.listResults(
      organizationId,
      projectId,
      evaluationId,
      query,
    );
  }
}
