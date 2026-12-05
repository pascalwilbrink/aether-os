// This file is generated from themis.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `policy-set-version.created`.
 */
export interface PolicySetVersionCreated {
  policySetId: string;
  policySetVersionId: string;
  version: number;
}

/**
 * Payload of `policy-set-version.deprecated`.
 */
export interface PolicySetVersionDeprecated {
  policySetId: string;
  policySetVersionId: string;
  scope: 'organization' | 'project' | 'agent';
}

/**
 * Payload of `policy-set-version.published`.
 */
export interface PolicySetVersionPublished {
  policySetId: string;
  policySetVersionId: string;
  version: number;
  scope: 'organization' | 'project' | 'agent';
  /**
   * The version this one replaced (deprecated), if any.
   */
  previousVersionId: string | null;
}

/**
 * Payload of `policy-set.archived`.
 */
export interface PolicySetArchived {
  policySetId: string;
}

/**
 * Payload of `policy-set.created`.
 */
export interface PolicySetCreated {
  policySetId: string;
  scope: 'organization' | 'project' | 'agent';
  projectId: string | null;
  name: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `policy-set.updated`.
 */
export interface PolicySetUpdated {
  policySetId: string;
  name: string;
}

/** Every Themis event type, mapped to its payload. */
export interface ThemisEventPayloads {
  'policy-set-version.created': PolicySetVersionCreated;
  'policy-set-version.deprecated': PolicySetVersionDeprecated;
  'policy-set-version.published': PolicySetVersionPublished;
  'policy-set.archived': PolicySetArchived;
  'policy-set.created': PolicySetCreated;
  'policy-set.updated': PolicySetUpdated;
}

export type ThemisEventType = keyof ThemisEventPayloads;

/** Every Themis event type in the spec. */
export const THEMIS_EVENT_TYPES = [
  'policy-set-version.created',
  'policy-set-version.deprecated',
  'policy-set-version.published',
  'policy-set.archived',
  'policy-set.created',
  'policy-set.updated',
] as const satisfies readonly ThemisEventType[];
