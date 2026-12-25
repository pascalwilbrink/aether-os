import { Controller, Get, Param, Query } from '@nestjs/common';

import { RequirePermission, ZodSerializerDto } from '@hephaestus/core';

import {
  KnowledgeUsedParams,
  KnowledgeUsePage,
  ListKnowledgeUsedQuery,
} from './dto/knowledge-used.dto.js';
import { ExecutionKnowledgeService } from './execution-knowledge.service.js';

/** The knowledge a task's executions used (docs/knowledge.md, Search). */
@Controller(
  'organizations/:organizationId/projects/:projectId/tasks/:taskId/knowledge-used',
)
export class KnowledgeUsedController {
  constructor(private readonly knowledge: ExecutionKnowledgeService) {}

  @Get()
  @RequirePermission('task:read', { project: 'projectId' })
  @ZodSerializerDto(KnowledgeUsePage)
  list(
    @Param() { organizationId, projectId, taskId }: KnowledgeUsedParams,
    @Query() query: ListKnowledgeUsedQuery,
  ) {
    return this.knowledge.listForTask(organizationId, projectId, taskId, query);
  }
}
