import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  ETag,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
  type ApiTypes,
} from '@hephaestus/core';

import { CreatePlannedTaskRequest } from './dto/create-planned-task.request.js';
import { PlannedTaskParams } from './dto/planned-task.params.js';
import { PlannedTaskResponse } from './dto/planned-task.response.js';
import { TaskPlansService } from './task-plans.service.js';

const IN_PROJECT = { project: 'projectId' };

/** Tasks from a predefined plan (docs/tasks.md, Predefined plans). */
@Controller('organizations/:organizationId/projects/:projectId/planned-tasks')
export class PlannedTasksController {
  constructor(private readonly plans: TaskPlansService) {}

  /** 201 for a new task, 200 for the one this `Idempotency-Key` created before. */
  @Post()
  @Created()
  @RequirePermission('task:create', IN_PROJECT)
  @RateLimit(...RATE_LIMITS.tasksCreate)
  @ZodSerializerDto(PlannedTaskResponse)
  @ETag()
  async create(
    @Param() { organizationId, projectId }: PlannedTaskParams,
    @Body() body: CreatePlannedTaskRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('authorization') authorization: string,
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
    const { task, created } = await this.plans.createPredefined(
      organizationId,
      projectId,
      body as ApiTypes.CreatePlannedTaskRequest,
      idempotencyKey,
      bearerToken(authorization),
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return task;
  }
}

function bearerToken(authorization: string): string {
  return authorization.replace(/^Bearer\s+/i, '');
}
