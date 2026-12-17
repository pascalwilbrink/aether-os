import "server-only";

import { config } from "../config";
import type { components } from "./generated/ergon-api";
import { call, type Page } from "./http";

/** Ergon types, generated from ../contracts/ergon.openapi.yaml. */
export type ErgonSchemas = components["schemas"];
export type WorkItem = ErgonSchemas["WorkItemResponse"];
export type WorkItemRequest = ErgonSchemas["WorkItemRequest"];
export type WorkItemStatus = ErgonSchemas["WorkItemStatus"];
export type WorkItemAction = ErgonSchemas["WorkItemAction"];
export type WorkAssignment = ErgonSchemas["WorkAssignmentResponse"];
export type WorkAssignmentRequest = ErgonSchemas["WorkAssignmentRequest"];
export type WorkExecution = ErgonSchemas["WorkExecutionResponse"];
export type WorkActivity = ErgonSchemas["WorkActivityResponse"];
export type WorkItemUpdate = ErgonSchemas["WorkItemUpdate"];
export type WorkDependency = ErgonSchemas["WorkDependencyResponse"];
export type WorkDependencyRequest = ErgonSchemas["WorkDependencyRequest"];

const ergon = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.ergonUrl, path, token, init);

const workItemsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/work-items`;
const workItemOf = (organizationId: string, workItemId: string) =>
  `${workItemsOf(organizationId)}/${workItemId}`;

// --- Work items (`work:read`, `work:write` in a project; `org:work:*` outside any) ---

/**
 * A project's work items, or the organization's outside any project when
 * `projectId` is null; newest first (the first 100), optionally of one
 * status or the children of one work item.
 */
export const listWorkItems = (
  token: string,
  organizationId: string,
  projectId: string | null,
  filter: { status?: WorkItemStatus; parentId?: string } = {},
) => {
  const query = new URLSearchParams({ limit: "100" });
  if (projectId) query.set("projectId", projectId);
  if (filter.status) query.set("status", filter.status);
  if (filter.parentId) query.set("parentId", filter.parentId);
  return ergon<Page<WorkItem>>(
    `${workItemsOf(organizationId)}?${query}`,
    token,
  );
};

export const getWorkItem = (
  token: string,
  organizationId: string,
  workItemId: string,
) => ergon<WorkItem>(workItemOf(organizationId, workItemId), token);

export const createWorkItem = (
  token: string,
  organizationId: string,
  body: WorkItemRequest,
) =>
  ergon<WorkItem>(workItemsOf(organizationId), token, {
    method: "POST",
    body,
  });

/** Replaces the work item's content, if it's still at `version`. */
export const updateWorkItem = (
  token: string,
  organizationId: string,
  workItemId: string,
  version: number,
  body: WorkItemUpdate,
) =>
  ergon<WorkItem>(workItemOf(organizationId, workItemId), token, {
    method: "PUT",
    body,
    headers: { "if-match": `"${version}"` },
  });

/** Moves the work item through its lifecycle, if it's still at `version`. */
export const transitionWorkItem = (
  token: string,
  organizationId: string,
  workItemId: string,
  version: number,
  body: ErgonSchemas["WorkItemTransitionRequest"],
) =>
  ergon<WorkItem>(
    `${workItemOf(organizationId, workItemId)}/transitions`,
    token,
    { method: "POST", body, headers: { "if-match": `"${version}"` } },
  );

/** Its record, oldest first (the first 100). */
export const listWorkActivity = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<Page<WorkActivity>>(
    `${workItemOf(organizationId, workItemId)}/activity?limit=100`,
    token,
  );

/** The Hephaestus tasks started for it, newest first. */
export const listWorkExecutions = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<Page<WorkExecution>>(
    `${workItemOf(organizationId, workItemId)}/executions?limit=50`,
    token,
  );

/** Its assignments, active and ended, newest first. */
export const listWorkAssignments = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<Page<WorkAssignment>>(
    `${workItemOf(organizationId, workItemId)}/assignments?limit=100`,
    token,
  );

/** Assigns someone a role; a new `responsible` ends the old one. */
export const createWorkAssignment = (
  token: string,
  organizationId: string,
  workItemId: string,
  body: WorkAssignmentRequest,
) =>
  ergon<WorkAssignment>(
    `${workItemOf(organizationId, workItemId)}/assignments`,
    token,
    { method: "POST", body },
  );

export const endWorkAssignment = (
  token: string,
  organizationId: string,
  workItemId: string,
  assignmentId: string,
) =>
  ergon<WorkAssignment>(
    `${workItemOf(organizationId, workItemId)}/assignments/${assignmentId}/end`,
    token,
    { method: "POST", body: {} },
  );

// --- Dependencies (`work:write` on both work items) ---

/** Every dependency the work item is on either side of (at most 200), oldest first. */
export const listWorkItemDependencies = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<{ items: WorkDependency[] }>(
    `${workItemOf(organizationId, workItemId)}/dependencies`,
    token,
  );

export const createWorkDependency = (
  token: string,
  organizationId: string,
  body: WorkDependencyRequest,
) =>
  ergon<WorkDependency>(
    `/v1/organizations/${organizationId}/work-dependencies`,
    token,
    { method: "POST", body },
  );

export const deleteWorkDependency = (
  token: string,
  organizationId: string,
  dependencyId: string,
) =>
  ergon<void>(
    `/v1/organizations/${organizationId}/work-dependencies/${dependencyId}`,
    token,
    { method: "DELETE" },
  );
