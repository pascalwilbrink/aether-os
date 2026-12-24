import "server-only";

import { config } from "../config";
import type { components } from "./generated/mnemon-api";
import { call, type Page } from "./http";

/**
 * Mnemon's audit log (`docs/audit.md`), read for the Audit log page. Types
 * generated from contracts/mnemon.openapi.yaml (`pnpm generate:api`).
 */
export type AuditEntry = components["schemas"]["AuditEntry"];
export type AuditServiceName = components["schemas"]["AuditService"];

export interface AuditQuery {
  projectId?: string;
  service?: AuditServiceName;
  eventType?: string;
  actor?: string;
  aggregateId?: string;
  from?: string;
  to?: string;
}

/** One page of the organization's entries, newest first. */
export const listAuditEntries = (
  token: string,
  organizationId: string,
  query: AuditQuery,
  cursor: string | null,
  limit = 50,
) => {
  const search = new URLSearchParams({ limit: String(limit) });
  for (const [key, value] of Object.entries(query)) {
    if (value) search.set(key, value);
  }
  if (cursor) search.set("cursor", cursor);
  return call<Page<AuditEntry>>(
    config.mnemonUrl,
    `/v1/organizations/${organizationId}/audit-entries?${search}`,
    token,
  );
};
