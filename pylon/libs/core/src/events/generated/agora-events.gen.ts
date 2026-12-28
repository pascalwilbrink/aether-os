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
  'skill-version.published',
  'skill.archived',
  'skill.created',
] as const satisfies readonly AgoraEventType[];
