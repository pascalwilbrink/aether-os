import type { TenantPurgeOptions } from '../purge/tenant-purge.js';

/**
 * Exporting an organization's data (docs/export.md): when Polis asks
 * (`organization-export.requested`), every service writes what it keeps for
 * the organization into a zip in Loculus and says so with
 * `tenant-export.completed` (or `tenant-export.failed`); Polis puts the
 * parts together.
 */

/** What a service subscribes to from Polis: `subscribe: { polis: [...TENANT_EXPORT_SUBSCRIPTIONS] }`. */
export const TENANT_EXPORT_SUBSCRIPTIONS = [
  'organization-export.requested',
] as const;

/** What a service publishes for its part: add both to `publish`. */
export const TENANT_EXPORT_COMPLETED = 'tenant-export.completed';
export const TENANT_EXPORT_FAILED = 'tenant-export.failed';
export const TENANT_EXPORT_EVENTS = [
  TENANT_EXPORT_COMPLETED,
  TENANT_EXPORT_FAILED,
] as const;

/**
 * The local event a service handles (`@OnDomainEvent(TENANT_EXPORT)`) to
 * add what isn't rows of its own (`TenantExportRun.add`): Polis's members'
 * names and addresses, Loculus's file bytes.
 */
export const TENANT_EXPORT = 'krepis.tenant-export';

/** `organization-export.requested`'s payload. */
export interface OrganizationExportRequestedPayload {
  exportId: string;
  organizationId: string;
  requestedBy: string;
}

/** One table of a part: its columns, those left out and its rows. */
export interface ExportedTable {
  table: string;
  columns: string[];
  leftOut: string[];
  rows: number;
}

/** A file of a part beside its main zip: file bytes (`TenantExportRun.addFiles`). */
export interface TenantExportPartFile {
  fileId: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

/** `tenant-export.completed`'s payload. */
export interface TenantExportCompletedPayload {
  exportId: string;
  organizationId: string;
  service: string;
  fileId: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  tables: { table: string; rows: number }[];
  /** More zips of the part: file bytes, at most `filePartMaxBytes` each. */
  files?: TenantExportPartFile[];
}

/** `tenant-export.failed`'s payload. */
export interface TenantExportFailedPayload {
  exportId: string;
  organizationId: string;
  service: string;
  /** Why, without the data: `files-not-configured`, `too-large`, `failed`. */
  reason: string;
}

/** A file whose bytes go into the export (`TenantExportRun.addFiles`). */
export interface ExportFile {
  /** Where it goes in its zip, `/`-separated. */
  path: string;
  sizeBytes: number;
  /** Its bytes, or null when they're gone (listed as missing). */
  open(): Promise<AsyncIterable<Uint8Array> | null>;
  /** What the zip's manifest says of it beside its path, size and SHA-256. */
  describe?: Record<string, unknown>;
}

/** Lines a service adds to its part, beside its tables (`TENANT_EXPORT`). */
export interface TenantExportRun {
  organizationId: string;
  exportId: string;
  /** Adds `<name>.jsonl` with these objects, one a line. */
  add(name: string, rows: Iterable<object> | AsyncIterable<object>): void;
  /**
   * Adds files' bytes, in zips of their own beside the part (Loculus's
   * files): `export-<exportId>-<service>-<name>-<n>.zip`, each at most
   * `filePartMaxBytes`, with a `manifest.json` of what it holds.
   */
  addFiles(
    name: string,
    files: Iterable<ExportFile> | AsyncIterable<ExportFile>,
  ): void;
}

/** The largest zip of file bytes, by default (docs/export.md): 2 GiB. */
export const DEFAULT_FILE_PART_MAX_BYTES = 2 * 1024 ** 3;

export const TENANT_EXPORT_OPTIONS = Symbol('TENANT_EXPORT_OPTIONS');

/**
 * Which rows: the purge's (the same tables, columns and references), so
 * pass the service's purge options here too. Which columns: all but those
 * named like secrets (`SECRET_COLUMN`) and `exportExclude`.
 */
export interface TenantExportOptions extends Pick<
  TenantPurgeOptions,
  'exclude' | 'organizationColumns' | 'tableColumns' | 'references'
> {
  /** Columns, or a whole table (no `columns`), never exported. */
  exportExclude?: readonly { table: string; columns?: readonly string[] }[];
  /** Columns named like secrets that aren't (`token_count`): exported anyway. */
  exportInclude?: readonly { table: string; column: string }[];
  /** The largest zip of file bytes (`addFiles`); 2 GiB by default. */
  filePartMaxBytes?: number;
}

/**
 * Column names left out of every export: hashes, secrets, tokens,
 * passwords and credentials (docs/export.md, Security).
 */
export const SECRET_COLUMN =
  /(^|_)(hash|secret|token|password|credential|credentials|private_key)(_|$)|^(password|credential)/;
