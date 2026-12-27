import "server-only";

import { config } from "../config";
import type { components } from "./generated/ergon-api";
import { all, call, type Page } from "./http";

/**
 * Ergon's work items, read for projects' progress (Atlas doesn't change
 * them). Types generated from contracts/ergon.openapi.yaml (`pnpm generate:api`).
 */
export type WorkItem = components["schemas"]["WorkItemResponse"];

/** Every work item of a project (`work:read` in it: owners and admins have it in every project). */
export const listProjectWorkItems = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  all((cursor) => {
    const search = new URLSearchParams({ projectId, limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<WorkItem>>(
      config.ergonUrl,
      `/v1/organizations/${organizationId}/work-items?${search}`,
      token,
    );
  });

/** The organization's work outside any project (`org:work:read`). */
export const listOrganizationWorkItems = (
  token: string,
  organizationId: string,
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<WorkItem>>(
      config.ergonUrl,
      `/v1/organizations/${organizationId}/work-items?${search}`,
      token,
    );
  });
