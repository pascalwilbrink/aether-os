import { Body, Controller, Headers, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';

import { RATE_LIMITS, RateLimit, RequirePermission } from '@hephaestus/core';

import { InvokeAgentParams } from './dto/invoke-agent.params.js';
import { RunAgentInput } from './dto/run-agent-input.js';
import { SessionRunsService } from './session-runs.service.js';
import { bearer, streamRun } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

/**
 * Calling an agent from an organization's own systems over AG-UI
 * (../../../../docs/agent-calls.md): the input's `threadId` is the session,
 * opened on first use; then a run like any session's. Krepis's guard keeps a
 * token limited to agents (`agent_ids`) to those.
 */
@Controller('organizations/:organizationId/projects/:projectId/agents/:agentId')
export class AgentCallsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly runs: SessionRunsService,
  ) {}

  @Post('agui')
  @RequirePermission('agent:invoke', { project: 'projectId' })
  @RateLimit(...RATE_LIMITS.agentsInvoke)
  async invoke(
    @Param() { organizationId, projectId, agentId }: InvokeAgentParams,
    @Body() input: RunAgentInput,
    @Headers('authorization') authorization: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.sessions.openForAgentCall(
      organizationId,
      projectId,
      agentId,
      input.threadId,
    );
    const run = await this.runs.start(
      organizationId,
      projectId,
      input.threadId,
      input,
      bearer(authorization),
    );
    await streamRun(run, response);
  }
}
