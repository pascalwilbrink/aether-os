// This file is generated from agora.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `agent-version.deprecated`.
 */
export interface AgentVersionDeprecated {
  agentId: string;
  agentVersionId: string;
}

/**
 * Payload of `agent-version.published`.
 */
export interface AgentVersionPublished {
  agentId: string;
  agentVersionId: string;
  /**
   * The agent-scoped policy set version (Themis) it pins, as `version.policySetVersionId`; null for none.
   */
  policySetVersionId: string | null;
  /**
   * The version it replaced, now deprecated (`agent-version.deprecated` follows); null for the first.
   */
  previousVersionId: string | null;
  /**
   * The whole version, as `AgentVersionResponse` in `agora.openapi.yaml` (immutable once created).
   */
  version: {
    id: string;
    agentId: string;
    organizationId: string;
    version: number;
    status: 'draft' | 'published' | 'deprecated';
    instructions: string;
    model: {
      provider: string;
      model: string;
      temperature?: number;
      maxTokens?: number;
    };
    capabilities: string[];
    tools: {
      name: string;
      enabled: boolean;
      tools?: string[];
    }[];
    skills: {
      name: string;
      version: string;
      enabled: boolean;
      candidate?: {
        id: string;
        revision: number;
      };
    }[];
    runtime: {
      provider: string;
      executionMode: 'standard' | 'coding';
      sandboxRequired: boolean;
      networkAccess?: 'none' | 'restricted';
      engine?: 'mastra' | 'routine';
      routine?: {
        routineId: string;
        ownerUserId: string;
      };
      allowedHosts?: string[];
      maxSteps?: number;
      vocabulary?: 'none' | 'tools' | 'brief' | 'glossary';
      sandboxImage?: string;
      sandboxMemoryMb?: number;
      sandboxWorkspaceMb?: number;
    };
    /**
     * The agent-scoped policy set version (Themis) it pins; null for none. Left out by versions published before pins existed.
     */
    policySetVersionId?: string | null;
    /**
     * Its trial, as `AgentVersionResponse.trial`; null if it never had one. Left out by versions published before trials existed.
     */
    trial?: {
      status: 'open' | 'closed';
      openedBy: string;
      openedAt: string;
      closedAt: string | null;
    } | null;
    createdBy: string;
    createdAt: string;
    publishedAt: string | null;
  };
}

/**
 * Payload of `agent-version.trial-closed`.
 */
export interface AgentVersionTrialClosed {
  agentId: string;
  agentVersionId: string;
}

/**
 * Payload of `agent-version.trial-opened`.
 */
export interface AgentVersionTrialOpened {
  agentId: string;
  agentVersionId: string;
  /**
   * The agent-scoped policy set version (Themis) it pins, as `version.policySetVersionId`; null for none.
   */
  policySetVersionId: string | null;
  /**
   * The whole version, as `AgentVersionResponse` in `agora.openapi.yaml` (immutable once created).
   */
  version: {
    id: string;
    agentId: string;
    organizationId: string;
    version: number;
    status: 'draft' | 'published' | 'deprecated';
    instructions: string;
    model: {
      provider: string;
      model: string;
      temperature?: number;
      maxTokens?: number;
    };
    capabilities: string[];
    tools: {
      name: string;
      enabled: boolean;
      tools?: string[];
    }[];
    skills: {
      name: string;
      version: string;
      enabled: boolean;
      candidate?: {
        id: string;
        revision: number;
      };
    }[];
    runtime: {
      provider: string;
      executionMode: 'standard' | 'coding';
      sandboxRequired: boolean;
      networkAccess?: 'none' | 'restricted';
      engine?: 'mastra' | 'routine';
      routine?: {
        routineId: string;
        ownerUserId: string;
      };
      allowedHosts?: string[];
      maxSteps?: number;
      vocabulary?: 'none' | 'tools' | 'brief' | 'glossary';
      sandboxImage?: string;
      sandboxMemoryMb?: number;
      sandboxWorkspaceMb?: number;
    };
    /**
     * The agent-scoped policy set version (Themis) it pins; null for none. Left out by versions published before pins existed.
     */
    policySetVersionId?: string | null;
    /**
     * Its trial, as `AgentVersionResponse.trial`; null if it never had one. Left out by versions published before trials existed.
     */
    trial?: {
      status: 'open' | 'closed';
      openedBy: string;
      openedAt: string;
      closedAt: string | null;
    } | null;
    createdBy: string;
    createdAt: string;
    publishedAt: string | null;
  };
}

/**
 * Payload of `agent.archived`.
 */
export interface AgentArchived {
  agentId: string;
}

/**
 * Payload of `agent.created`.
 */
export interface AgentCreated {
  agentId: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `council-version.deprecated`.
 */
export interface CouncilVersionDeprecated {
  councilId: string;
  councilVersionId: string;
}

/**
 * Payload of `council-version.published`.
 */
export interface CouncilVersionPublished {
  councilId: string;
  councilVersionId: string;
  /**
   * The version it replaced, now deprecated (`council-version.deprecated` follows); null for the first.
   */
  previousVersionId: string | null;
  /**
   * The whole version, as `CouncilVersionResponse` in `agora.openapi.yaml` (immutable once created).
   */
  version: {
    id: string;
    councilId: string;
    organizationId: string;
    version: number;
    status: 'draft' | 'published' | 'deprecated';
    facilitator: {
      agentId: string;
    };
    members: {
      agentId: string;
      participation: 'required' | 'conditional' | 'optional';
      when?: string;
      role?: string;
    }[];
    settings: {
      defaultMode:
        'direct' | 'facilitated' | 'discussion' | 'planning' | 'delegation';
      allowDirectInteraction: boolean;
      allowDiscussion: boolean;
      allowPlanning: boolean;
      allowDelegation: boolean;
      requireSynthesis: boolean;
    };
    discussion: {
      maxRounds: number;
      allowAgentResponses: boolean;
      requireFacilitatorConclusion: boolean;
    };
    createdBy: string;
    createdAt: string;
    publishedAt: string | null;
  };
}

/**
 * Payload of `council.archived`.
 */
export interface CouncilArchived {
  councilId: string;
}

/**
 * Payload of `council.created`.
 */
export interface CouncilCreated {
  councilId: string;
  key: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `skill-candidate.approved`.
 */
export interface SkillCandidateApproved {
  candidateId: string;
  revision: number;
  skillId: string;
  skillVersionId: string;
  skillVersion: number;
  /**
   * The drafts made, the target agent's first.
   */
  agentVersionIds: string[];
  acknowledgeUnevaluated: boolean;
  approvedBy: string;
}

/**
 * Payload of `skill-candidate.changes-requested`.
 */
export interface SkillCandidateChangesRequested {
  candidateId: string;
  revision: number;
  by: string;
}

/**
 * Payload of `skill-candidate.checked`.
 */
export interface SkillCandidateChecked {
  candidateId: string;
  revision: number;
  /**
   * Where the checks left it.
   */
  status: 'check_failed' | 'evaluating' | 'ready';
  errors: {
    code: string;
    path: string | null;
  }[];
  warnings: {
    code: string;
    path: string | null;
  }[];
}

/**
 * Payload of `skill-candidate.evaluated`.
 */
export interface SkillCandidateEvaluated {
  candidateId: string;
  revision: number;
  skillId: string | null;
  name: string;
  agentId: string;
  status: 'ready' | 'below_bar';
  evaluation: 'not_evaluated' | 'evaluated';
  reason: 'disabled' | 'no_suites' | null;
  meetsBar: boolean | null;
  complete: boolean;
  comparisons: {
    role: 'target' | 'regression';
    suiteId: string;
    comparisonId: string | null;
    status: 'requested' | 'running' | 'completed' | 'cancelled' | 'rejected';
    verdicts: {
      cases: number;
      passRate: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
      firstRoundPassRate:
        'better' | 'worse' | 'no_clear_difference' | 'too_few';
      meanJudgeScore: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
      meanRounds: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
    } | null;
  }[];
}

/**
 * Payload of `skill-candidate.proposed`.
 */
export interface SkillCandidateProposed {
  candidateId: string;
  revision: number;
  skillId: string | null;
  name: string;
  baseVersion: number | null;
  agentId: string;
  source: {
    kind: 'person' | 'task';
    taskId: string | null;
    executionId: string | null;
  };
  proposedBy: string;
}

/**
 * Payload of `skill-candidate.rejected`.
 */
export interface SkillCandidateRejected {
  candidateId: string;
  revision: number;
  by: string;
}

/**
 * Payload of `skill-candidate.trial-opened`.
 */
export interface SkillCandidateTrialOpened {
  candidateId: string;
  revision: number;
  revisionId: string;
  skillId: string | null;
  name: string;
  description: string;
  files: {
    path: string;
    content: string;
  }[];
  fileCount: number;
  sizeBytes: number;
  trialAgentVersionId: string;
}

/**
 * Payload of `skill-candidate.withdrawn`.
 */
export interface SkillCandidateWithdrawn {
  candidateId: string;
  revision: number;
  by: string;
}

/**
 * Payload of `skill-extraction.ended`.
 */
export interface SkillExtractionEnded {
  extractionId: string;
  status: 'succeeded' | 'failed';
  taskId: string | null;
  candidateId: string | null;
  failureCode: string | null;
}

/**
 * Payload of `skill-extraction.requested`.
 */
export interface SkillExtractionRequested {
  extractionId: string;
  reason: 'person' | 'revision' | 'opportunity' | 'struggling';
  agentId: string;
  skillId: string | null;
  candidateId: string | null;
  evidenceTaskIds: string[];
  requestedBy: string;
}

/**
 * Payload of `skill-signal.declined`.
 */
export interface SkillSignalDeclined {
  signalId: string;
  kind: 'opportunity' | 'struggling';
  reason: 'not_configured' | 'not_taken' | 'weekly_limit';
  agentId: string;
  /**
   * A struggling skill's name; null for an opportunity.
   */
  skillName: string | null;
  skillVersion: string | null;
  projectId: string;
}

/**
 * Payload of `skill-version.deprecated`.
 */
export interface SkillVersionDeprecated {
  skillId: string;
  skillVersionId: string;
  version: number;
}

/**
 * Payload of `skill-version.published`.
 */
export interface SkillVersionPublished {
  skillId: string;
  skillVersionId: string;
  /**
   * The whole version, as `SkillVersionResponse` in `agora.openapi.yaml` with its files (immutable once created).
   */
  version: {
    id: string;
    skillId: string;
    organizationId: string;
    name: string;
    version: number;
    description: string;
    files: {
      path: string;
      content: string;
    }[];
    fileCount: number;
    sizeBytes: number;
    /**
     * `{ kind: manual, writtenBy }`, or `{ kind: extracted, candidateId, revision, … }` as in `agora.openapi.yaml`'s `SkillVersionProvenance`; left out by versions published before it was kept.
     */
    provenance?: {
      kind: 'manual' | 'extracted';
    };
    createdBy: string;
    createdAt: string;
  };
}

/**
 * Payload of `skill.archived`.
 */
export interface SkillArchived {
  skillId: string;
}

/**
 * Payload of `skill.created`.
 */
export interface SkillCreated {
  skillId: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

/** Every Agora event type, mapped to its payload. */
export interface AgoraEventPayloads {
  'agent-version.deprecated': AgentVersionDeprecated;
  'agent-version.published': AgentVersionPublished;
  'agent-version.trial-closed': AgentVersionTrialClosed;
  'agent-version.trial-opened': AgentVersionTrialOpened;
  'agent.archived': AgentArchived;
  'agent.created': AgentCreated;
  'council-version.deprecated': CouncilVersionDeprecated;
  'council-version.published': CouncilVersionPublished;
  'council.archived': CouncilArchived;
  'council.created': CouncilCreated;
  'skill-candidate.approved': SkillCandidateApproved;
  'skill-candidate.changes-requested': SkillCandidateChangesRequested;
  'skill-candidate.checked': SkillCandidateChecked;
  'skill-candidate.evaluated': SkillCandidateEvaluated;
  'skill-candidate.proposed': SkillCandidateProposed;
  'skill-candidate.rejected': SkillCandidateRejected;
  'skill-candidate.trial-opened': SkillCandidateTrialOpened;
  'skill-candidate.withdrawn': SkillCandidateWithdrawn;
  'skill-extraction.ended': SkillExtractionEnded;
  'skill-extraction.requested': SkillExtractionRequested;
  'skill-signal.declined': SkillSignalDeclined;
  'skill-version.deprecated': SkillVersionDeprecated;
  'skill-version.published': SkillVersionPublished;
  'skill.archived': SkillArchived;
  'skill.created': SkillCreated;
}

export type AgoraEventType = keyof AgoraEventPayloads;

/** Every Agora event type in the spec. */
export const AGORA_EVENT_TYPES = [
  'agent-version.deprecated',
  'agent-version.published',
  'agent-version.trial-closed',
  'agent-version.trial-opened',
  'agent.archived',
  'agent.created',
  'council-version.deprecated',
  'council-version.published',
  'council.archived',
  'council.created',
  'skill-candidate.approved',
  'skill-candidate.changes-requested',
  'skill-candidate.checked',
  'skill-candidate.evaluated',
  'skill-candidate.proposed',
  'skill-candidate.rejected',
  'skill-candidate.trial-opened',
  'skill-candidate.withdrawn',
  'skill-extraction.ended',
  'skill-extraction.requested',
  'skill-signal.declined',
  'skill-version.deprecated',
  'skill-version.published',
  'skill.archived',
  'skill.created',
] as const satisfies readonly AgoraEventType[];
