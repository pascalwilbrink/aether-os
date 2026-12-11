import { Inject, Injectable } from '@nestjs/common';

import {
  SANDBOX_LIMITS,
  sandboxRuntimeProblems,
  type ApiTypes,
  type SandboxLimits,
} from '@hephaestus/core';
import { ToolServerInvalidError, ToolServersService } from '@hephaestus/tools';

import { AgentRuntimeInvalidError } from './agent.errors.js';

/** What an agent version chooses from Hephaestus: its tools and sandbox. */
export type AgentVersionChoices = ApiTypes.AgentVersionCheckRequest;

/**
 * Whether an agent version's tools and sandbox settings can be chosen in an
 * organization: Hephaestus owns the tool servers and the sandboxes, so Agora
 * asks here
 * (`POST …/agent-version-checks`) before it creates a version (its model it
 * checks with Pylon's catalogue, its skills itself). Throws the same 409s
 * as creating one.
 */
@Injectable()
export class AgentVersionChecks {
  constructor(
    private readonly toolServers: ToolServersService,
    @Inject(SANDBOX_LIMITS) private readonly limits: SandboxLimits,
  ) {}

  async assertChoosable(
    organizationId: string,
    choices: AgentVersionChoices,
  ): Promise<void> {
    if (choices.runtime) {
      const problems = sandboxRuntimeProblems(choices.runtime, this.limits);
      if (problems.length > 0) {
        throw new AgentRuntimeInvalidError(problems);
      }
    }
    await this.assertTools(organizationId, choices.tools);
  }

  /**
   * Each tool server at most once, and an enabled one must exist (a
   * disabled entry may name one that doesn't, yet or any more).
   */
  private async assertTools(
    organizationId: string,
    tools: AgentVersionChoices['tools'],
  ): Promise<void> {
    const names = tools.map((tool) => tool.name);
    const repeated = names.filter((name, i) => names.indexOf(name) !== i);
    if (repeated.length > 0) {
      throw new ToolServerInvalidError(
        `Tool server ${repeated[0]} is listed more than once in tools.`,
      );
    }
    const unknown = await this.toolServers.unknownNames(
      organizationId,
      tools.filter((tool) => tool.enabled).map((tool) => tool.name),
    );
    if (unknown.length > 0) {
      throw new ToolServerInvalidError(
        `The organization has no tool server named ${unknown.join(', ')}.`,
      );
    }
  }
}
