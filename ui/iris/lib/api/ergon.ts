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
export type WorkComment = ErgonSchemas["WorkCommentResponse"];
export type WorkArtifactLink = ErgonSchemas["WorkArtifactLinkResponse"];
export type WorkArtifactLinkRequest = ErgonSchemas["WorkArtifactLinkRequest"];
export type WorkHandoff = ErgonSchemas["WorkHandoffResponse"];
export type WorkHandoffRequest = ErgonSchemas["WorkHandoffRequest"];
export type WorkQueue = ErgonSchemas["WorkQueueResponse"];
export type WorkQueueRequest = ErgonSchemas["WorkQueueRequest"];
export type WorkQueueUpdate = ErgonSchemas["WorkQueueUpdate"];
export type WorkTemplate = ErgonSchemas["WorkTemplateResponse"];
export type WorkTemplateRequest = ErgonSchemas["WorkTemplateRequest"];
export type WorkTemplateUpdate = ErgonSchemas["WorkTemplateUpdate"];
export type WorkFromTemplateRequest = ErgonSchemas["WorkFromTemplateRequest"];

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

// --- Comments (the work item's write permission; only the author edits) ---

/**
 * Its comments, oldest first (the first 200: two pages, Ergon gives at most
 * 100 at a time), deleted ones as tombstones.
 */
export const listWorkComments = async (
  token: string,
  organizationId: string,
  workItemId: string,
): Promise<Page<WorkComment>> => {
  const page = (cursor?: string) => {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    return ergon<Page<WorkComment>>(
      `${workItemOf(organizationId, workItemId)}/comments?${query}`,
      token,
    );
  };
  const first = await page();
  if (!first.nextCursor) return first;
  const second = await page(first.nextCursor);
  return {
    items: [...first.items, ...second.items],
    nextCursor: second.nextCursor,
  };
};

export const createWorkComment = (
  token: string,
  organizationId: string,
  workItemId: string,
  body: string,
) =>
  ergon<WorkComment>(
    `${workItemOf(organizationId, workItemId)}/comments`,
    token,
    {
      method: "POST",
      body: { body },
    },
  );

/** Replaces a comment's text, if it's still at `version` (the earlier text is kept as a revision). */
export const updateWorkComment = (
  token: string,
  organizationId: string,
  workItemId: string,
  commentId: string,
  version: number,
  body: string,
) =>
  ergon<WorkComment>(
    `${workItemOf(organizationId, workItemId)}/comments/${commentId}`,
    token,
    { method: "PUT", body: { body }, headers: { "if-match": `"${version}"` } },
  );

/** Erases a comment's text and revisions, leaving a tombstone. */
export const deleteWorkComment = (
  token: string,
  organizationId: string,
  workItemId: string,
  commentId: string,
  version: number,
) =>
  ergon<void>(
    `${workItemOf(organizationId, workItemId)}/comments/${commentId}`,
    token,
    { method: "DELETE", headers: { "if-match": `"${version}"` } },
  );

// --- Artifacts (the work item's write permission) ---

/** What's linked to it (at most 200), oldest first. */
export const listWorkArtifacts = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<{ items: WorkArtifactLink[] }>(
    `${workItemOf(organizationId, workItemId)}/artifacts`,
    token,
  );

export const linkWorkArtifact = (
  token: string,
  organizationId: string,
  workItemId: string,
  body: WorkArtifactLinkRequest,
) =>
  ergon<WorkArtifactLink>(
    `${workItemOf(organizationId, workItemId)}/artifacts`,
    token,
    { method: "POST", body },
  );

export const unlinkWorkArtifact = (
  token: string,
  organizationId: string,
  workItemId: string,
  linkId: string,
) =>
  ergon<void>(
    `${workItemOf(organizationId, workItemId)}/artifacts/${linkId}`,
    token,
    { method: "DELETE" },
  );

// --- Handoffs (anyone who may change the work decides them) ---

/** Its handoffs, newest first (the first 50). */
export const listWorkHandoffs = (
  token: string,
  organizationId: string,
  workItemId: string,
) =>
  ergon<Page<WorkHandoff>>(
    `${workItemOf(organizationId, workItemId)}/handoffs?limit=50`,
    token,
  );

export const requestWorkHandoff = (
  token: string,
  organizationId: string,
  workItemId: string,
  body: WorkHandoffRequest,
) =>
  ergon<WorkHandoff>(
    `${workItemOf(organizationId, workItemId)}/handoffs`,
    token,
    { method: "POST", body },
  );

/** Accepts, declines or withdraws a waiting handoff. */
export const decideWorkHandoff = (
  token: string,
  organizationId: string,
  workItemId: string,
  handoffId: string,
  decision: "accept" | "decline" | "cancel",
  comment?: string,
) =>
  ergon<WorkHandoff>(
    `${workItemOf(organizationId, workItemId)}/handoffs/${handoffId}/${decision}`,
    token,
    { method: "POST", body: comment ? { comment } : {} },
  );

// --- Queues (the scope's read permission to see, write to manage) ---

const queuesOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/work-queues`;

/** A project's queues, or the organization's for work outside any project; by name. */
export const listWorkQueues = (
  token: string,
  organizationId: string,
  projectId: string | null,
) => {
  const query = new URLSearchParams({ limit: "100" });
  if (projectId) query.set("projectId", projectId);
  return ergon<Page<WorkQueue>>(`${queuesOf(organizationId)}?${query}`, token);
};

export const getWorkQueue = (
  token: string,
  organizationId: string,
  queueId: string,
) => ergon<WorkQueue>(`${queuesOf(organizationId)}/${queueId}`, token);

/** The work matching the queue now, oldest first (the first 100). */
export const listWorkQueueItems = (
  token: string,
  organizationId: string,
  queueId: string,
) =>
  ergon<Page<WorkItem>>(
    `${queuesOf(organizationId)}/${queueId}/items?limit=100`,
    token,
  );

export const createWorkQueue = (
  token: string,
  organizationId: string,
  body: WorkQueueRequest,
) =>
  ergon<WorkQueue>(queuesOf(organizationId), token, { method: "POST", body });

/** Replaces the queue's name, owner and filter, if it's still at `version`. */
export const updateWorkQueue = (
  token: string,
  organizationId: string,
  queueId: string,
  version: number,
  body: WorkQueueUpdate,
) =>
  ergon<WorkQueue>(`${queuesOf(organizationId)}/${queueId}`, token, {
    method: "PUT",
    body,
    headers: { "if-match": `"${version}"` },
  });

export const deleteWorkQueue = (
  token: string,
  organizationId: string,
  queueId: string,
) =>
  ergon<void>(`${queuesOf(organizationId)}/${queueId}`, token, {
    method: "DELETE",
  });

// --- Templates (the organization's: any member uses them, `org:work:write` manages them) ---

const templatesOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/work-templates`;

/**
 * The organization's templates, and a project's own with `projectId`; active
 * ones, or archived ones; by name.
 */
export const listWorkTemplates = (
  token: string,
  organizationId: string,
  projectId: string | null,
  status: "active" | "archived" = "active",
) => {
  const query = new URLSearchParams({ limit: "100", status });
  if (projectId) query.set("projectId", projectId);
  return ergon<Page<WorkTemplate>>(
    `${templatesOf(organizationId)}?${query}`,
    token,
  );
};

export const getWorkTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
) => ergon<WorkTemplate>(`${templatesOf(organizationId)}/${templateId}`, token);

export const createWorkTemplate = (
  token: string,
  organizationId: string,
  body: WorkTemplateRequest,
) =>
  ergon<WorkTemplate>(templatesOf(organizationId), token, {
    method: "POST",
    body,
  });

/** Replaces the template's name and content, if it's still at `version`. */
export const updateWorkTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
  version: number,
  body: WorkTemplateUpdate,
) =>
  ergon<WorkTemplate>(`${templatesOf(organizationId)}/${templateId}`, token, {
    method: "PUT",
    body,
    headers: { "if-match": `"${version}"` },
  });

export const archiveWorkTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
) =>
  ergon<WorkTemplate>(
    `${templatesOf(organizationId)}/${templateId}/archive`,
    token,
    { method: "POST", body: {} },
  );

/** Makes a work item and its parts from the template; returns the work item. */
export const createWorkFromTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
  body: WorkFromTemplateRequest,
) =>
  ergon<WorkItem>(
    `${templatesOf(organizationId)}/${templateId}/work-items`,
    token,
    { method: "POST", body },
  );
