import { Controller, Get, Param, Query } from '@nestjs/common';

import { RequirePermission, ZodSerializerDto } from '@kriterion/core';

import {
  AgentOutcomePage,
  CompareVersionsParams,
  CompareVersionsQuery,
  ListOutcomesParams,
  ListOutcomesQuery,
  OutcomeSummaryResponse,
  SummarizeOutcomesParams,
  SummarizeOutcomesQuery,
  VersionComparisonResponse,
} from './dto/outcomes.dto.js';
import { OutcomesService } from './outcomes.service.js';

/**
 * Agent outcomes (docs/outcomes.md). The organization-wide routes need an
 * organization token here and `org:insights:read`, or `task:read` in the
 * `projectId` asked for, in the service.
 */
@Controller('organizations/:organizationId')
export class OutcomesController {
  constructor(private readonly outcomes: OutcomesService) {}

  @Get('agent-outcomes/summary')
  @RequirePermission('org:read')
  @ZodSerializerDto(OutcomeSummaryResponse)
  summarize(
    @Param() { organizationId }: SummarizeOutcomesParams,
    @Query() query: SummarizeOutcomesQuery,
  ) {
    return this.outcomes.summarize(organizationId, query);
  }

  @Get('agents/:agentId/version-comparison')
  @RequirePermission('org:read')
  @ZodSerializerDto(VersionComparisonResponse)
  compare(
    @Param() { organizationId, agentId }: CompareVersionsParams,
    @Query() query: CompareVersionsQuery,
  ) {
    return this.outcomes.compare(organizationId, agentId, query);
  }

  @Get('projects/:projectId/agent-outcomes')
  @RequirePermission('task:read', { project: 'projectId' })
  @ZodSerializerDto(AgentOutcomePage)
  list(
    @Param() { organizationId, projectId }: ListOutcomesParams,
    @Query() query: ListOutcomesQuery,
  ) {
    return this.outcomes.list(organizationId, projectId, query);
  }
}
