import "server-only";

import { config } from "../config";
import type { components } from "./generated/seshat-api";
import { all, call, type Page } from "./http";

/**
 * Seshat's department knowledge, read for a department's page (Atlas doesn't
 * write it). Types generated from contracts/seshat.openapi.yaml (`pnpm generate:api`).
 */
export type KnowledgeItem = components["schemas"]["KnowledgeItemResponse"];

/** A department's own knowledge items, newest first, proposals included (`org:read`). */
export const listDepartmentKnowledge = (
  token: string,
  organizationId: string,
  departmentId: string,
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<KnowledgeItem>>(
      config.seshatUrl,
      `/v1/organizations/${organizationId}/departments/${departmentId}/knowledge/items?${search}`,
      token,
    );
  });
