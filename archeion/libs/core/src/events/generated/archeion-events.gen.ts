// This file is generated from archeion.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `provisioning-plan.created`.
 */
export interface ProvisioningPlanCreated {
  planId: string;
  sourceKind: 'template' | 'starter-kit';
  sourceName: string;
  sourceVersionId: string;
  sourceVersion: string;
  /**
   * How many steps.
   */
  steps: number;
  /**
   * How many files the setup task writes.
   */
  files: number;
  inputsSha256: string;
  createdBy: string;
}

/**
 * Payload of `starter-kit-version.created`.
 */
export interface StarterKitVersionCreated {
  starterKitId: string;
  starterKitVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `starter-kit-version.deprecated`.
 */
export interface StarterKitVersionDeprecated {
  starterKitId: string;
  starterKitVersionId: string;
  version: string;
}

/**
 * Payload of `starter-kit-version.published`.
 */
export interface StarterKitVersionPublished {
  starterKitId: string;
  starterKitVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `starter-kit-version.updated`.
 */
export interface StarterKitVersionUpdated {
  starterKitId: string;
  starterKitVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `starter-kit.archived`.
 */
export interface StarterKitArchived {
  starterKitId: string;
  name: string;
}

/**
 * Payload of `starter-kit.created`.
 */
export interface StarterKitCreated {
  starterKitId: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `starter-kit.updated`.
 */
export interface StarterKitUpdated {
  starterKitId: string;
  name: string;
}

/**
 * Payload of `template-version.created`.
 */
export interface TemplateVersionCreated {
  templateId: string;
  templateVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `template-version.deprecated`.
 */
export interface TemplateVersionDeprecated {
  templateId: string;
  templateVersionId: string;
  version: string;
}

/**
 * Payload of `template-version.published`.
 */
export interface TemplateVersionPublished {
  templateId: string;
  templateVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `template-version.updated`.
 */
export interface TemplateVersionUpdated {
  templateId: string;
  templateVersionId: string;
  version: string;
  /**
   * The package's SHA-256.
   */
  sha256: string;
}

/**
 * Payload of `template.archived`.
 */
export interface TemplateArchived {
  templateId: string;
  name: string;
}

/**
 * Payload of `template.created`.
 */
export interface TemplateCreated {
  templateId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  type: 'resource' | 'files';
}

/**
 * Payload of `template.updated`.
 */
export interface TemplateUpdated {
  templateId: string;
  name: string;
}

/** Every Archeion event type, mapped to its payload. */
export interface ArcheionEventPayloads {
  'provisioning-plan.created': ProvisioningPlanCreated;
  'starter-kit-version.created': StarterKitVersionCreated;
  'starter-kit-version.deprecated': StarterKitVersionDeprecated;
  'starter-kit-version.published': StarterKitVersionPublished;
  'starter-kit-version.updated': StarterKitVersionUpdated;
  'starter-kit.archived': StarterKitArchived;
  'starter-kit.created': StarterKitCreated;
  'starter-kit.updated': StarterKitUpdated;
  'template-version.created': TemplateVersionCreated;
  'template-version.deprecated': TemplateVersionDeprecated;
  'template-version.published': TemplateVersionPublished;
  'template-version.updated': TemplateVersionUpdated;
  'template.archived': TemplateArchived;
  'template.created': TemplateCreated;
  'template.updated': TemplateUpdated;
}

export type ArcheionEventType = keyof ArcheionEventPayloads;

/** Every Archeion event type in the spec. */
export const ARCHEION_EVENT_TYPES = [
  'provisioning-plan.created',
  'starter-kit-version.created',
  'starter-kit-version.deprecated',
  'starter-kit-version.published',
  'starter-kit-version.updated',
  'starter-kit.archived',
  'starter-kit.created',
  'starter-kit.updated',
  'template-version.created',
  'template-version.deprecated',
  'template-version.published',
  'template-version.updated',
  'template.archived',
  'template.created',
  'template.updated',
] as const satisfies readonly ArcheionEventType[];
