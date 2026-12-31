/** Loculus's limits (`FILE_MAX_BYTES`, the URLs' lifetimes, pending files' lifetime). */
export interface FilesOptions {
  maxBytes: number;
  /** `ORGANIZATION_FILE_MAX_BYTES`: organization files' limit (export parts). */
  organizationMaxBytes: number;
  uploadTtlSeconds: number;
  downloadTtlSeconds: number;
  /** `PENDING_FILE_TTL_HOURS`, in milliseconds. */
  pendingTtlMs: number;
  /** `PENDING_FILE_SWEEP_INTERVAL_MS`; 0: never. */
  sweepIntervalMs: number;
}

export const FILES_OPTIONS = Symbol('FILES_OPTIONS');
