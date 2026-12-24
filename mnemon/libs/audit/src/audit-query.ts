import type { AuditServiceName } from './audit-services.js';

/** The list's filters (`listAuditEntries`); every one given must match. */
export interface AuditFilters {
  projectId?: string;
  service?: AuditServiceName;
  /** An event type, or a prefix ending in `.`. */
  eventType?: string;
  /** A `sub`: the actor or whom it acted for. */
  actor?: string;
  aggregateId?: string;
  from?: Date;
  to?: Date;
}

/** `task.` is a prefix; `task.succeeded` an exact type. */
export function eventTypeFilter(
  eventType: string,
): { exact: string } | { prefix: string } {
  return eventType.endsWith('.') ? { prefix: eventType } : { exact: eventType };
}

/** Escapes `%`, `_` and `\` for a `LIKE` pattern. */
export function likePrefix(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
