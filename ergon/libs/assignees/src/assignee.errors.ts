import { DomainError } from '@ergon/core';

/** Where Ergon learns of each kind of assignee. */
const SOURCES: Record<string, string> = {
  person: "Ergon knows persons from Polis's events",
  team: 'Ergon asks Polis for teams',
  agent: "Ergon knows agents from Agora's events",
  council: "Ergon knows councils from Agora's events",
};

export class UnknownAssigneeError extends DomainError {
  constructor(kind: string, id: string) {
    super(
      `No ${kind} ${id} in this organization (${SOURCES[kind] ?? 'unknown'}).`,
      'UNKNOWN_ASSIGNEE',
    );
  }
}

export class TeamArchivedError extends DomainError {
  constructor(teamId: string) {
    super(`Team ${teamId} is archived.`, 'TEAM_ARCHIVED');
  }
}

export class CouncilArchivedError extends DomainError {
  constructor(councilId: string) {
    super(`Council ${councilId} is archived.`, 'COUNCIL_ARCHIVED');
  }
}

export class AgentArchivedError extends DomainError {
  constructor(agentId: string) {
    super(`Agent ${agentId} is archived.`, 'AGENT_ARCHIVED');
  }
}
