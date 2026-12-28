import { Controller, Get, Param } from '@nestjs/common';

import {
  createZodDto,
  PlatformAccess,
  zGetTaskBriefPath,
  zTaskBriefResponse,
  ZodSerializerDto,
  type ApiTypes,
} from '@hephaestus/core';

import { TasksService } from './tasks.service.js';

class TaskBriefParams extends createZodDto(zGetTaskBriefPath) {}
class TaskBriefResponse extends createZodDto(zTaskBriefResponse) {}

/**
 * For Kriterion, with its own token: a task's brief and criteria, to make a
 * suite's case from (../docs/skill-evolution.md, Suite from tasks).
 */
@Controller('organizations/:organizationId/tasks/:taskId/brief')
export class TaskBriefsController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @PlatformAccess('platform:read')
  @ZodSerializerDto(TaskBriefResponse)
  brief(
    @Param() { organizationId, taskId }: TaskBriefParams,
  ): Promise<ApiTypes.TaskBriefResponse> {
    return this.tasks.briefOf(organizationId, taskId);
  }
}
