import {
  AgentRuntime,
  type AgentRunInput,
  type AgentRunResult,
} from './agent-runtime.js';

/**
 * Picks the runtime by the agent version's engine (`runtime.engine`): a
 * Claude Code routine's (../docs/routines.md), or `AGENT_RUNTIME`'s for
 * everything else.
 */
export class EngineAgentRuntime extends AgentRuntime {
  constructor(
    private readonly standard: AgentRuntime,
    private readonly routine: AgentRuntime,
  ) {
    super();
  }

  run(input: AgentRunInput): Promise<AgentRunResult> {
    return input.agentVersion.runtime.engine === 'routine'
      ? this.routine.run(input)
      : this.standard.run(input);
  }
}
