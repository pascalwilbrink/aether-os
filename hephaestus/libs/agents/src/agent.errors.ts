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
      `Agent ${agentId} has no published or deprecated version ${versionId}.`,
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
