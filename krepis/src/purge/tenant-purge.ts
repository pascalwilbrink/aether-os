/**
 * Deleting a tenant (docs/deletion.md): when Polis deletes an organization
 * (`organization.deleted`) or a project (`project.deleted`), every service
 * deletes what it keeps for it and says so with `tenant-purge.completed`.
 */

/** What a service subscribes to from Polis for the purge: `subscribe: { polis: [...TENANT_PURGE_SUBSCRIPTIONS] }`. */
export const TENANT_PURGE_SUBSCRIPTIONS = [
  'organization.deleted',
  'project.deleted',
] as const;

/** What a service publishes when it has purged a tenant: add it to `publish`. */
export const TENANT_PURGE_COMPLETED = 'tenant-purge.completed';

/**
 * The local event a service handles (`@OnDomainEvent(TENANT_PURGE)`) to
 * delete what lives outside its database (secrets in OpenBao, stored
 * objects), before its rows go, in the same transaction. It must be
 * idempotent: a failed purge is run again from the start.
 */
export const TENANT_PURGE = 'krepis.tenant-purge';

/** Whose data goes: an organization's (`projectId` null) or one project's. */
export interface TenantPurge {
  organizationId: string;
  projectId: string | null;
}

/** `tenant-purge.completed`'s payload. */
export interface TenantPurgeCompletedPayload extends TenantPurge {
  /** The service that purged. */
  service: string;
  /** Rows deleted, across its tables. */
  deletedRows: number;
}

export const TENANT_PURGE_OPTIONS = Symbol('TENANT_PURGE_OPTIONS');

export interface TenantPurgeOptions {
  /**
   * Tables never purged: by default the inbox, the outbox and the
   * migrations. A service names tables that hold a tenant's column but
   * aren't its data.
   */
  exclude?: readonly string[];
  /**
   * Columns naming the organization a row belongs to, besides
   * `organization_id` (e.g. `owner_organization_id`).
   */
  organizationColumns?: readonly string[];
  /** Columns naming the project a row belongs to, besides `project_id`. */
  projectColumns?: readonly string[];
  /**
   * One table's column naming its tenant, under another name: a copy of
   * Polis's organizations keyed by `id`.
   */
  tableColumns?: readonly {
    table: string;
    column: string;
    tenant: 'organization' | 'project';
  }[];
  /**
   * References without a foreign key (rows that hang off a tenant's rows by
   * ID): deleted through them, like a foreign key that doesn't cascade.
   */
  references?: readonly {
    child: string;
    childColumns: readonly string[];
    parent: string;
    parentColumns: readonly string[];
  }[];
}
