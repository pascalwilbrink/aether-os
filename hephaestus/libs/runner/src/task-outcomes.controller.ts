import { Controller, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@hephaestus/core';

import {
  AnnounceTaskOutcomesQuery,
  TaskOutcomeAnnouncementResponse,
} from './dto/task-outcomes.dto.js';
import { TaskOutcomeAnnouncer } from './task-outcome-announcer.js';

/** Platform operators: finished tasks' outcomes, announced for Kriterion. */
@Controller('task-outcomes')
@PlatformAccess('platform:manage')
export class TaskOutcomesController {
  constructor(private readonly announcer: TaskOutcomeAnnouncer) {}

  /** The backfill of Kriterion's agent outcomes (docs/outcomes.md). */
  @Post('announce')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(TaskOutcomeAnnouncementResponse)
  async announce(@Query() { organizationId }: AnnounceTaskOutcomesQuery) {
    return { announced: await this.announcer.announce(organizationId) };
  }
}
