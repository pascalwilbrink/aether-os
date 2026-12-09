import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  FieldErrorCode,
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
  RATE_LIMITS,
  RateLimit,
} from '@kriterion/core';

import { JudgementParams } from './dto/judgement.params.js';
import { JudgementRequest } from './dto/judgement.request.js';
import { JudgementResponse } from './dto/judgement.response.js';
import { JudgementsParams } from './dto/judgements.params.js';
import { JudgementsService } from './judgements.service.js';

const IN_PROJECT = { project: 'projectId' };

@Controller('organizations/:organizationId/projects/:projectId/judgements')
export class JudgementsController {
  constructor(private readonly judgements: JudgementsService) {}

  /** 201 for a new judgement, 200 for the one this `Idempotency-Key` made before. */
  @Post()
  @RateLimit(...RATE_LIMITS.judge)
  @Created()
  @RequirePermission('model:invoke', IN_PROJECT)
  @ZodSerializerDto(JudgementResponse)
  async create(
    @Param() { organizationId, projectId }: JudgementsParams,
    @Body() body: JudgementRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('authorization') authorization: string,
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
    const { judgement, created } = await this.judgements.create(
      organizationId,
      projectId,
      body,
      idempotencyKey,
      authorization.replace(/^Bearer\s+/i, ''),
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return judgement;
  }

  @Get(':judgementId')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(JudgementResponse)
  findById(
    @Param() { organizationId, projectId, judgementId }: JudgementParams,
  ) {
    return this.judgements.findById(organizationId, projectId, judgementId);
  }
}
