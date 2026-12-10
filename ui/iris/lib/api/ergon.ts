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

const ergon = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.ergonUrl, path, token, init);

const workItemsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/work-items`;
const workItemOf = (organizationId: string, workItemId: string) =>
  `${workItemsOf(organizationId)}/${workItemId}`;

// --- A project's work items (`work:read`, `work:write`) ---

/** The project's work items, newest first (the first 100), optionally of one status. */
export const listWorkItems = (
  token: string,
  organizationId: string,
  projectId: string,
  status?: WorkItemStatus,
) => {
  const query = new URLSearchParams({ projectId, limit: "100" });
  if (status) query.set("status", status);
  return ergon<Page<WorkItem>>(
    `${workItemsOf(organizationId)}?${query}`,
    token,
  );
};

/** A work item's children (the first 100). */
export const listChildWorkItems = (
  token: string,
  organizationId: string,
  projectId: string,
  parentId: string,
) =>
  ergon<Page<WorkItem>>(
    `${workItemsOf(organizationId)}?${new URLSearchParams({ projectId, parentId, limit: "100" })}`,
    token,
  );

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
