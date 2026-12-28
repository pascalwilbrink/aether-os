import { DomainError } from '@hephaestus/core';

export class AgentArchivedError extends DomainError {
  constructor(agentId: string) {
    super(`Agent ${agentId} is archived.`, 'AGENT_ARCHIVED');
  }
}

export class AgentNotPublishedError extends DomainError {
  constructor(agentId: string) {
    super(`Agent ${agentId} has no published version.`, 'AGENT_NOT_PUBLISHED');
  }
}

/** A task names a version the agent doesn't have (in the copy). */
export class AgentVersionInvalidError extends DomainError {
  constructor(agentId: string, versionId: string) {
    super(
      `Agent ${agentId} has no published or deprecated version ${versionId} (a draft only for an evaluation, while its trial is open).`,
      'AGENT_VERSION_INVALID',
    );
  }
}

/**
 * An Agora event about an agent Hephaestus hasn't heard of yet (its
 * `agent.created` hasn't arrived): thrown so the consumer retries it later.
 */
export class AgentNotCopiedYetError extends Error {
  constructor(agentId: string) {
    super(`Agent ${agentId} isn't in Hephaestus's copy yet`);
  }
}

/** A version's sandbox image or sizes aren't ones Hephaestus allows. */
export class AgentRuntimeInvalidError extends DomainError {
  constructor(problems: string[]) {
    super(problems.join(' '), 'AGENT_RUNTIME_INVALID');
  }
}

/**
 * A task for a routine agent that isn't its owner's work (../docs/routines.md):
 * a routine runs on its owner's Claude subscription.
 */
export class AgentRoutineNotOwnerError extends DomainError {
  constructor(agentId: string) {
    super(
      `Agent ${agentId} runs on its owner's Claude Code routine: only its owner's tasks (and their subtasks) use it.`,
      'AGENT_ROUTINE_NOT_OWNER',
    );
  }
}

/** A routine agent asked to do what only Hephaestus's own runtime does. */
export class AgentRoutineUnsupportedError extends DomainError {
  constructor(agentId: string, what: string) {
    super(
      `Agent ${agentId} runs on a Claude Code routine, which doesn't ${what}.`,
      'AGENT_ROUTINE_UNSUPPORTED',
    );
  }
}
