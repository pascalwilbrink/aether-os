import { Body, Controller, Headers, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';

import { RATE_LIMITS, RateLimit, RequirePermission } from '@hephaestus/core';

import {
  InvokeAgentParams,
  InvokeCouncilParams,
} from './dto/invoke-agent.params.js';
import { RunAgentInput } from './dto/run-agent-input.js';
import { SessionRunsService } from './session-runs.service.js';
import { bearer, streamRun } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

/**
 * Calling an agent or a council from an organization's own systems over
 * AG-UI (../../../../docs/agent-calls.md): the input's `threadId` is the
 * session, opened on first use; then a run like any session's. Krepis's
 * guard keeps a token limited to agents (`agent_ids`) to those, and such a
 * token calls no council.
 */
@Controller('organizations/:organizationId/projects/:projectId')
export class AgentCallsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly runs: SessionRunsService,
  ) {}

  @Post('agents/:agentId/agui')
  @RequirePermission('agent:invoke', { project: 'projectId' })
  @RateLimit(...RATE_LIMITS.agentsInvoke)
  invokeAgent(
    @Param() { organizationId, projectId, agentId }: InvokeAgentParams,
    @Body() input: RunAgentInput,
    @Headers('authorization') authorization: string,
    @Res() response: Response,
  ): Promise<void> {
    return this.invoke(
      organizationId,
      projectId,
      { agentId },
      input,
      authorization,
      response,
    );
  }

  @Post('councils/:councilId/agui')
  @RequirePermission('agent:invoke', { project: 'projectId' })
  @RateLimit(...RATE_LIMITS.agentsInvoke)
  invokeCouncil(
    @Param() { organizationId, projectId, councilId }: InvokeCouncilParams,
    @Body() input: RunAgentInput,
    @Headers('authorization') authorization: string,
    @Res() response: Response,
  ): Promise<void> {
    return this.invoke(
      organizationId,
      projectId,
      { councilId },
      input,
      authorization,
      response,
    );
  }

  private async invoke(
    organizationId: string,
    projectId: string,
    target: { agentId: string } | { councilId: string },
    input: RunAgentInput,
    authorization: string,
    response: Response,
  ): Promise<void> {
    await this.sessions.openForAgentCall(
      organizationId,
      projectId,
      target,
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
