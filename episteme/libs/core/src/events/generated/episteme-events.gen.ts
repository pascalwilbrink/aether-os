// This file is generated from episteme.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `knowledge-category.created`.
 */
export interface KnowledgeCategoryCreated {
  category: {
    id: string;
    parentId: string | null;
  };
}

/**
 * Payload of `knowledge-category.deleted`.
 */
export interface KnowledgeCategoryDeleted {
  category: {
    id: string;
    parentId: string | null;
  };
}

/**
 * Payload of `knowledge-category.updated`.
 */
export interface KnowledgeCategoryUpdated {
  category: {
    id: string;
    parentId: string | null;
  };
}

/**
 * Payload of `knowledge-relationship.added`.
 */
export interface KnowledgeRelationshipAdded {
  relationship: {
    id: string;
    fromResourceId: string;
    toResourceId: string;
    toVersionId: string | null;
    type:
      | 'related_to'
      | 'depends_on'
      | 'supersedes'
      | 'implements'
      | 'describes'
      | 'references'
      | 'part_of'
      | 'derived_from';
  };
}

/**
 * Payload of `knowledge-relationship.removed`.
 */
export interface KnowledgeRelationshipRemoved {
  relationship: {
    id: string;
    fromResourceId: string;
    toResourceId: string;
    toVersionId: string | null;
    type:
      | 'related_to'
      | 'depends_on'
      | 'supersedes'
      | 'implements'
      | 'describes'
      | 'references'
      | 'part_of'
      | 'derived_from';
  };
}

/**
 * Payload of `knowledge-resource.archived`.
 */
export interface KnowledgeResourceArchived {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  /**
   * Its published version, which is no longer current; null when it had none.
   */
  withdrawnVersionId: string | null;
}

/**
 * Payload of `knowledge-resource.created`.
 */
export interface KnowledgeResourceCreated {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
}

/**
 * Payload of `knowledge-resource.deleted`.
 */
export interface KnowledgeResourceDeleted {
  resourceId: string;
}

/**
 * Payload of `knowledge-resource.expired`.
 */
export interface KnowledgeResourceExpired {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  expiresAt: string;
  /**
   * Its published version, no longer current.
   */
  withdrawnVersionId: string | null;
}

/**
 * Payload of `knowledge-resource.review-due`.
 */
export interface KnowledgeResourceReviewDue {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  reviewDueAt: string;
}

/**
 * Payload of `knowledge-resource.reviewed`.
 */
export interface KnowledgeResourceReviewed {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  /**
   * When the next review is due; null without a review schedule.
   */
  nextReviewDueAt: string | null;
}

/**
 * Payload of `knowledge-resource.superseded`.
 */
export interface KnowledgeResourceSuperseded {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  supersededBy: string;
  /**
   * Its published version, no longer current; null when it was already withdrawn (expired).
   */
  withdrawnVersionId: string | null;
}

/**
 * Payload of `knowledge-resource.updated`.
 */
export interface KnowledgeResourceUpdated {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  changedFields: (
    | 'title'
    | 'description'
    | 'tags'
    | 'category'
    | 'metadata'
    | 'scopes'
    | 'stewards'
    | 'access'
    | 'reviewSchedule'
  )[];
}

/**
 * Payload of `knowledge-review-rules.updated`.
 */
export interface KnowledgeReviewRulesUpdated {
  /**
   * The API's `KnowledgeType`.
   */
  knowledgeType: string;
  approvalsRequired: number;
  authorMayApprove: boolean;
  agentsMayDraft: boolean;
  /**
   * True once reset to the defaults.
   */
  isDefault: boolean;
}

/**
 * Payload of `knowledge-type-schema.deleted`.
 */
export interface KnowledgeTypeSchemaDeleted {
  /**
   * The API's `KnowledgeType`.
   */
  knowledgeType: string;
  /**
   * Its fields' keys; empty when it was deleted.
   */
  fieldKeys: string[];
}

/**
 * Payload of `knowledge-type-schema.updated`.
 */
export interface KnowledgeTypeSchemaUpdated {
  /**
   * The API's `KnowledgeType`.
   */
  knowledgeType: string;
  /**
   * Its fields' keys; empty when it was deleted.
   */
  fieldKeys: string[];
}

/**
 * Payload of `knowledge-version.approved`.
 */
export interface KnowledgeVersionApproved {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  reviewId: string;
}

/**
 * Payload of `knowledge-version.created`.
 */
export interface KnowledgeVersionCreated {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
}

/**
 * Payload of `knowledge-version.indexing-failed`.
 */
export interface KnowledgeVersionIndexingFailed {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  versionId: string;
  /**
   * Seshat's reason, for the people who govern the resource (never shown to agents).
   */
  error: string;
  failedAt: string;
}

/**
 * Payload of `knowledge-version.published`.
 */
export interface KnowledgeVersionPublished {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  /**
   * The version published before it, now superseded (`knowledge-version.withdrawn` for it too); null for the first.
   */
  previousVersionId: string | null;
}

/**
 * Payload of `knowledge-version.reindex-requested`.
 */
export interface KnowledgeVersionReindexRequested {
  /**
   * The resource as it is after the change, without its title, description or content.
   */
  resource: {
    id: string;
    /**
     * The project that owns it; null for the organization's or a department's.
     */
    projectId: string | null;
    /**
     * The department that owns it; null for the organization's or a project's.
     */
    departmentId: string | null;
    /**
     * The API's `KnowledgeType`.
     */
    knowledgeType: string;
    status:
      | 'draft'
      | 'active'
      | 'under_review'
      | 'expired'
      | 'superseded'
      | 'archived';
    tags: string[];
    /**
     * Its category in the organization's taxonomy, or null.
     */
    categoryId: string | null;
    /**
     * Departments, teams and projects of Polis; empty for the whole organization.
     */
    scopes: {
      type: 'department' | 'team' | 'project';
      id: string;
    }[];
    /**
     * Persons of Polis, by ID.
     */
    stewards: {
      role: 'owner' | 'maintainer' | 'reviewer' | 'approver';
      personId: string;
    }[];
    /**
     * Who may read it. Restricted, only its stewards, the persons, teams, departments and service accounts named, and whoever may govern it; Seshat serves its passages only to those Episteme's `POST …/knowledge/readable` says may read it.
     */
    access: {
      mode: 'organization' | 'restricted';
      persons: string[];
      teams: string[];
      departments: string[];
      serviceAccounts: string[];
    };
    publishedVersionId: string | null;
    latestVersionNumber: number;
  };
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
}

/**
 * Payload of `knowledge-version.rejected`.
 */
export interface KnowledgeVersionRejected {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  reviewId: string;
}

/**
 * Payload of `knowledge-version.returned`.
 */
export interface KnowledgeVersionReturned {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  reviewId: string;
  reason: 'changes_requested' | 'withdrawn';
}

/**
 * Payload of `knowledge-version.submitted`.
 */
export interface KnowledgeVersionSubmitted {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  reviewId: string;
}

/**
 * Payload of `knowledge-version.withdrawn`.
 */
export interface KnowledgeVersionWithdrawn {
  resourceId: string;
  version: {
    id: string;
    number: number;
    state:
      | 'draft'
      | 'in_review'
      | 'approved'
      | 'rejected'
      | 'published'
      | 'superseded';
    /**
     * SHA-256 of the content (hex).
     */
    checksum: string;
    basedOnVersionId: string | null;
  };
  reason:
    | 'superseded'
    | 'resource_archived'
    | 'resource_expired'
    | 'resource_superseded';
}

/** Every Episteme event type, mapped to its payload. */
export interface EpistemeEventPayloads {
  'knowledge-category.created': KnowledgeCategoryCreated;
  'knowledge-category.deleted': KnowledgeCategoryDeleted;
  'knowledge-category.updated': KnowledgeCategoryUpdated;
  'knowledge-relationship.added': KnowledgeRelationshipAdded;
  'knowledge-relationship.removed': KnowledgeRelationshipRemoved;
  'knowledge-resource.archived': KnowledgeResourceArchived;
  'knowledge-resource.created': KnowledgeResourceCreated;
  'knowledge-resource.deleted': KnowledgeResourceDeleted;
  'knowledge-resource.expired': KnowledgeResourceExpired;
  'knowledge-resource.review-due': KnowledgeResourceReviewDue;
  'knowledge-resource.reviewed': KnowledgeResourceReviewed;
  'knowledge-resource.superseded': KnowledgeResourceSuperseded;
  'knowledge-resource.updated': KnowledgeResourceUpdated;
  'knowledge-review-rules.updated': KnowledgeReviewRulesUpdated;
  'knowledge-type-schema.deleted': KnowledgeTypeSchemaDeleted;
  'knowledge-type-schema.updated': KnowledgeTypeSchemaUpdated;
  'knowledge-version.approved': KnowledgeVersionApproved;
  'knowledge-version.created': KnowledgeVersionCreated;
  'knowledge-version.indexing-failed': KnowledgeVersionIndexingFailed;
  'knowledge-version.published': KnowledgeVersionPublished;
  'knowledge-version.reindex-requested': KnowledgeVersionReindexRequested;
  'knowledge-version.rejected': KnowledgeVersionRejected;
  'knowledge-version.returned': KnowledgeVersionReturned;
  'knowledge-version.submitted': KnowledgeVersionSubmitted;
  'knowledge-version.withdrawn': KnowledgeVersionWithdrawn;
}

export type EpistemeEventType = keyof EpistemeEventPayloads;

/** Every Episteme event type in the spec. */
export const EPISTEME_EVENT_TYPES = [
  'knowledge-category.created',
  'knowledge-category.deleted',
  'knowledge-category.updated',
  'knowledge-relationship.added',
  'knowledge-relationship.removed',
  'knowledge-resource.archived',
  'knowledge-resource.created',
  'knowledge-resource.deleted',
  'knowledge-resource.expired',
  'knowledge-resource.review-due',
  'knowledge-resource.reviewed',
  'knowledge-resource.superseded',
  'knowledge-resource.updated',
  'knowledge-review-rules.updated',
  'knowledge-type-schema.deleted',
  'knowledge-type-schema.updated',
  'knowledge-version.approved',
  'knowledge-version.created',
  'knowledge-version.indexing-failed',
  'knowledge-version.published',
  'knowledge-version.reindex-requested',
  'knowledge-version.rejected',
  'knowledge-version.returned',
  'knowledge-version.submitted',
  'knowledge-version.withdrawn',
] as const satisfies readonly EpistemeEventType[];
