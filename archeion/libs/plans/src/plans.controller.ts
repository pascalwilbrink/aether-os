import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
} from '@archeion/core';

import {
  CreatePlanRequest,
  ListPlansQuery,
  PlanPage,
  PlanParams,
  PlanResponse,
  PlansParams,
} from './dto/plans.dto.js';
import { PlansService } from './plans.service.js';

/**
 * Provisioning plans (`../../docs/archeion.md`, Provisioning plans): made
 * and read with `org:template:read`; Initium applies them.
 */
@Controller('organizations/:organizationId/provisioning-plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  /** 201 for a new plan, 200 for the one this `Idempotency-Key` made before. */
  @Post()
  @Created()
  @RequirePermission('org:template:read')
  @RateLimit(...RATE_LIMITS.renders)
  @ZodSerializerDto(PlanResponse)
  async create(
    @Param() { organizationId }: PlansParams,
    @Body() body: CreatePlanRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!idempotencyKey || idempotencyKey.length > 200) {
      throw new ValidationProblemException([
        {
          pointer: null,
          parameter: 'Idempotency-Key',
          code: idempotencyKey ? 'INVALID' : 'REQUIRED',
          detail:
            'An Idempotency-Key header of 1 to 200 characters is required.',
        },
      ]);
    }
    const { plan, created } = await this.plans.create(
      organizationId,
      body,
      idempotencyKey,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return plan;
  }

  @Get()
  @RequirePermission('org:template:read')
  @ZodSerializerDto(PlanPage)
  list(
    @Param() { organizationId }: PlansParams,
    @Query() { limit, cursor, createdBy }: ListPlansQuery,
  ) {
    return this.plans.list(organizationId, createdBy === 'me', {
      limit,
      cursor,
    });
  }

  @Get(':planId')
  @RequirePermission('org:template:read')
  @ZodSerializerDto(PlanResponse)
  findById(@Param() { organizationId, planId }: PlanParams) {
    return this.plans.findById(organizationId, planId);
  }
}
