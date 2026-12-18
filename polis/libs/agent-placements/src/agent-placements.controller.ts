import { Body, Controller, Get, Param, Put } from '@nestjs/common';

import {
  ETag,
  PlatformAccess,
  RequirePermission,
  ZodSerializerDto,
} from '@polis/core';

import { AgentPlacementsService } from './agent-placements.service.js';
import { AgentPlacementParams } from './dto/agent-placement.params.js';
import { AgentPlacementResponse } from './dto/agent-placement.response.js';
import { UpdateAgentPlacementRequest } from './dto/update-agent-placement.request.js';

@Controller('organizations/:organizationId/agent-placements')
export class AgentPlacementsController {
  constructor(private readonly placements: AgentPlacementsService) {}

  @Get(':agentId')
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(AgentPlacementResponse)
  @ETag()
  find(@Param() { organizationId, agentId }: AgentPlacementParams) {
    return this.placements.find(organizationId, agentId);
  }

  @Put(':agentId')
  @RequirePermission('org:manage')
  @ZodSerializerDto(AgentPlacementResponse)
  @ETag()
  update(
    @Param() { organizationId, agentId }: AgentPlacementParams,
    @Body() body: UpdateAgentPlacementRequest,
  ) {
    return this.placements.update(organizationId, agentId, body);
  }
}
