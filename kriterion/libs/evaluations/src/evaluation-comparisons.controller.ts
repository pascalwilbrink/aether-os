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

import {
  EvaluationComparisonDetail,
  EvaluationComparisonPage,
  EvaluationComparisonParams,
  EvaluationComparisonRequest,
  EvaluationComparisonResponse,
  EvaluationComparisonsParams,
  ListEvaluationComparisonsQuery,
} from './dto/evaluation-comparison.dto.js';
import { EvaluationComparisonsService } from './evaluation-comparisons.service.js';

const IN_PROJECT = { project: 'projectId' };

@Controller(
  'organizations/:organizationId/projects/:projectId/evaluation-comparisons',
)
export class EvaluationComparisonsController {
  constructor(private readonly comparisons: EvaluationComparisonsService) {}

  /** 201 for a new comparison, 200 for the one this `Idempotency-Key` started. */
  @Post()
  @RateLimit(...RATE_LIMITS.evaluate)
  @Created()
  @RequirePermission('task:create', IN_PROJECT)
  @ZodSerializerDto(EvaluationComparisonResponse)
  async create(
    @Param() { organizationId, projectId }: EvaluationComparisonsParams,
    @Body() body: EvaluationComparisonRequest,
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
    const { comparison, created } = await this.comparisons.start(
      organizationId,
      projectId,
      body,
      idempotencyKey,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return comparison;
  }

  @Get()
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationComparisonPage)
  list(
    @Param() { organizationId, projectId }: EvaluationComparisonsParams,
    @Query() query: ListEvaluationComparisonsQuery,
  ) {
    return this.comparisons.list(organizationId, projectId, query);
  }

  @Get(':comparisonId')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(EvaluationComparisonDetail)
  detail(
    @Param()
    { organizationId, projectId, comparisonId }: EvaluationComparisonParams,
  ) {
    return this.comparisons.detail(organizationId, projectId, comparisonId);
  }

  @Post(':comparisonId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('task:cancel', IN_PROJECT)
  @ZodSerializerDto(EvaluationComparisonResponse)
  cancel(
    @Param()
    { organizationId, projectId, comparisonId }: EvaluationComparisonParams,
  ) {
    return this.comparisons.cancel(organizationId, projectId, comparisonId);
  }
}
