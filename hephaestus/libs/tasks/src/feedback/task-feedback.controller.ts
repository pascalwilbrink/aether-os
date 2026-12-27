import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
} from '@nestjs/common';

import {
  CurrentPrincipal,
  RequirePermission,
  ZodSerializerDto,
  type Principal,
} from '@hephaestus/core';

import {
  ListTaskFeedbackParams,
  ListTaskFeedbackQuery,
  TaskFeedbackPage,
  TaskFeedbackParams,
  TaskFeedbackRequest,
  TaskFeedbackResponse,
} from './task-feedback.dto.js';
import { TaskFeedbackService } from './task-feedback.service.js';

const IN_PROJECT = { project: 'projectId' } as const;

/** People's ratings of a task's result (docs/outcomes.md, Feedback). */
@Controller(
  'organizations/:organizationId/projects/:projectId/tasks/:taskId/feedback',
)
export class TaskFeedbackController {
  constructor(private readonly feedback: TaskFeedbackService) {}

  @Get()
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(TaskFeedbackPage)
  list(
    @Param() { organizationId, projectId, taskId }: ListTaskFeedbackParams,
    @Query() query: ListTaskFeedbackQuery,
  ) {
    return this.feedback.list(organizationId, projectId, taskId, query);
  }

  @Get('mine')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(TaskFeedbackResponse)
  mine(
    @Param() { organizationId, projectId, taskId }: TaskFeedbackParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.feedback.mine(organizationId, projectId, taskId, principal);
  }

  @Put('mine')
  @RequirePermission('task:read', IN_PROJECT)
  @ZodSerializerDto(TaskFeedbackResponse)
  rate(
    @Param() { organizationId, projectId, taskId }: TaskFeedbackParams,
    @Body() body: TaskFeedbackRequest,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.feedback.rate(
      organizationId,
      projectId,
      taskId,
      principal,
      body,
    );
  }

  @Delete('mine')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('task:read', IN_PROJECT)
  withdraw(
    @Param() { organizationId, projectId, taskId }: TaskFeedbackParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.feedback.withdraw(organizationId, projectId, taskId, principal);
  }
}
