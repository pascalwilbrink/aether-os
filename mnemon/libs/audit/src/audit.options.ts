export const AUDIT_OPTIONS = Symbol('AUDIT_OPTIONS');

export interface AuditOptions {
  /** How long entries are kept. */
  retentionMs: number;
  /** How often the pruner runs; 0: never (tests call `prune`). */
  pruneIntervalMs: number;
}
