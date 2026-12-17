"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveWorkTemplate,
  createWorkFromTemplate,
  createWorkQueue,
  createWorkTemplate,
  deleteWorkQueue,
  updateWorkQueue,
  updateWorkTemplate,
  createWorkAssignment,
  createWorkComment,
  decideWorkHandoff,
  deleteWorkComment,
  linkWorkArtifact,
  requestWorkHandoff,
  unlinkWorkArtifact,
  updateWorkComment,
  createWorkDependency,
  createWorkItem,
  deleteWorkDependency,
  endWorkAssignment,
  getWorkItem,
  transitionWorkItem,
  updateWorkItem,
} from "@/lib/api/ergon";
import { messageOf } from "@/lib/api/messages";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import {
  artifactLinkOf,
  assignmentOf,
  commentBodyOf,
  dependencyOf,
  fromTemplateOf,
  handoffOf,
  queueOf,
  queuePath,
  templateOf,
  templatePath,
  isWorkItemAction,
  newWorkItemOf,
  workItemPath,
  workItemUpdateOf,
  workPath,
  type WorkItemAction,
  type WorkScope,
} from "@/lib/work";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";

/** A work item in its scope (a project's, or the organization's outside any). */
export type WorkItemRef = WorkScope & { workItemId: string };

const itemPath = (ref: WorkItemRef) => `${workPath(ref)}/${ref.workItemId}`;

const ergonMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "Your role doesn't allow that: changing work needs editor or above in a project, member or above outside one.",
    PROJECT_ARCHIVED: "The project is archived.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    INVALID_TRANSITION: "The work has moved on; reload to see where it is.",
    VERSION_MISMATCH: "The work has changed meanwhile; reload to see it.",
    REVIEW_REQUIRED: "This work needs a review: submit it, then approve it.",
    CHILDREN_OPEN: "Its child work items are still open.",
    WORK_ITEM_CLOSED: "The work is done or cancelled.",
    ALREADY_ASSIGNED: "They already have that role on this work.",
    UNKNOWN_ASSIGNEE:
      "Ergon doesn't know them yet (a person or agent it hasn't heard of): try again in a moment.",
    AGENT_ARCHIVED: "That agent is archived.",
    DEPENDENCY_CYCLE:
      "That would make a circle: the other work already waits for this one.",
    SELF_DEPENDENCY: "Work can't depend on itself.",
    DEPENDENCY_EXISTS: "They're already related that way.",
    DEPENDENCY_LIMIT: "A work item has at most 200 dependencies.",
    ARTIFACT_ALREADY_LINKED: "That's already linked in this role.",
    ARTIFACT_LIMIT: "A work item has at most 200 links.",
    HANDOFF_PENDING:
      "Someone has already been asked: wait for their answer, or withdraw it.",
    HANDOFF_RESOLVED: "That request has already been answered.",
    TEAM_ARCHIVED: "That team is archived.",
    COUNCIL_ARCHIVED: "That council is archived.",
    WORK_QUEUE_EXISTS: "There's already a queue with that name here.",
    WORK_QUEUE_LIMIT: "There are at most 100 queues here.",
    WORK_TEMPLATE_EXISTS: "There's already a template with that name here.",
    WORK_TEMPLATE_ARCHIVED: "That template is archived.",
    COMMENT_DELETED: "That comment was deleted.",
  });

/**
 * Creates work in the scope, then opens it: in a project (and its
 * department), or the organization's outside any project; a child of
 * `parentId` when given, in its parent's project.
 */
export async function createWorkItemAction(
  ref: WorkScope & { parentId?: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, workPath(ref));
  const values = valuesOf(form);
  let path: string;
  try {
    const project = ref.projectId
      ? await getProject(session.accessToken, ref.organizationId, ref.projectId)
      : null;
    const parsed = newWorkItemOf(values, {
      projectId: ref.projectId,
      departmentId: project?.departmentId ?? null,
      parentId: ref.parentId ?? null,
    });
    if ("error" in parsed) return { error: parsed.error, values };
    path = workItemPath(
      await createWorkItem(
        session.accessToken,
        ref.organizationId,
        parsed.request,
      ),
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(path);
}

/** Replaces the work item's content, if it hasn't changed since the page was read, then opens it. */
export async function updateWorkItemAction(
  ref: WorkItemRef & { version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  try {
    const item = await getWorkItem(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
    );
    const parsed = workItemUpdateOf(values, item);
    if ("error" in parsed) return { error: parsed.error, values };
    await updateWorkItem(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(itemPath(ref));
}

/** Moves the work item on (`plan`, `start`, `approve`, …), if it hasn't changed since the page was read. */
export async function transitionWorkItemAction(
  ref: WorkItemRef & { version: number; action: WorkItemAction },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  if (!isWorkItemAction(ref.action)) return { error: "Unknown action." };
  try {
    await transitionWorkItem(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.version,
      { action: ref.action },
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Assigns a person or an agent a role; a new responsible one replaces the old. */
export async function assignWorkAction(
  ref: WorkItemRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = assignmentOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await createWorkAssignment(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Ends an active assignment. */
export async function endWorkAssignmentAction(
  ref: WorkItemRef & { assignmentId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await endWorkAssignment(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.assignmentId,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Relates the work item to another: it blocks it, is blocked by it, or relates to it. */
export async function addWorkDependencyAction(
  ref: WorkItemRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = dependencyOf(values, ref.workItemId);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await createWorkDependency(
      session.accessToken,
      ref.organizationId,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Removes a dependency the work item is on either side of. */
export async function removeWorkDependencyAction(
  ref: WorkItemRef & { dependencyId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await deleteWorkDependency(
      session.accessToken,
      ref.organizationId,
      ref.dependencyId,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Adds a comment to the work item. */
export async function addWorkCommentAction(
  ref: WorkItemRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = commentBodyOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await createWorkComment(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      parsed.body,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Replaces the text of the person's own comment, if it hasn't changed since the page was read. */
export async function editWorkCommentAction(
  ref: WorkItemRef & { commentId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = commentBodyOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await updateWorkComment(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.commentId,
      ref.version,
      parsed.body,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Deletes a comment: its text and earlier versions are erased, a tombstone stays. */
export async function deleteWorkCommentAction(
  ref: WorkItemRef & { commentId: string; version: number },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await deleteWorkComment(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.commentId,
      ref.version,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Links a pull request, a web page or a knowledge item to the work, in a role. */
export async function linkWorkArtifactAction(
  ref: WorkItemRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = artifactLinkOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await linkWorkArtifact(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

export async function unlinkWorkArtifactAction(
  ref: WorkItemRef & { linkId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await unlinkWorkArtifact(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.linkId,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Asks someone to review the work, help with it, take it on or take it over. */
export async function requestWorkHandoffAction(
  ref: WorkItemRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  const values = valuesOf(form);
  const parsed = handoffOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await requestWorkHandoff(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Takes the work over: a takeover to the person's own person, accepted at once. */
export async function takeOverWorkAction(
  ref: WorkItemRef & { personId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await requestWorkHandoff(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      {
        kind: "takeover",
        to: { kind: "person", id: ref.personId },
        reason: "Taking it over.",
      },
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/** Accepts, declines or withdraws the waiting handoff. */
export async function decideWorkHandoffAction(
  ref: WorkItemRef & {
    handoffId: string;
    decision: "accept" | "decline" | "cancel";
  },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, itemPath(ref));
  try {
    await decideWorkHandoff(
      session.accessToken,
      ref.organizationId,
      ref.workItemId,
      ref.handoffId,
      ref.decision,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

// --- Queues ---

/** Creates a queue in the scope, then opens it. */
export async function createWorkQueueAction(
  scope: WorkScope,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    scope.organizationId,
    queuePath(scope),
  );
  const values = valuesOf(form);
  const parsed = queueOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  let path: string;
  try {
    const queue = await createWorkQueue(
      session.accessToken,
      scope.organizationId,
      { ...parsed.request, projectId: scope.projectId },
    );
    path = queuePath(scope, queue.id);
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(path);
}

/** Replaces a queue's name, owner and filter, if it hasn't changed since the page was read. */
export async function updateWorkQueueAction(
  ref: WorkScope & { queueId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    queuePath(ref, ref.queueId),
  );
  const values = valuesOf(form);
  const parsed = queueOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await updateWorkQueue(
      session.accessToken,
      ref.organizationId,
      ref.queueId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Deletes a queue (only the filter: its work stays), then back to the queues. */
export async function deleteWorkQueueAction(
  ref: WorkScope & { queueId: string },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    queuePath(ref, ref.queueId),
  );
  try {
    await deleteWorkQueue(session.accessToken, ref.organizationId, ref.queueId);
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  redirect(queuePath(ref));
}

// --- Templates ---

/** Creates a template of the scope (a project's, or the organization's), then opens it. */
export async function createWorkTemplateAction(
  scope: WorkScope,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    scope.organizationId,
    templatePath(scope),
  );
  const values = valuesOf(form);
  const parsed = templateOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  let path: string;
  try {
    const template = await createWorkTemplate(
      session.accessToken,
      scope.organizationId,
      { ...parsed.request, projectId: scope.projectId },
    );
    path = templatePath(scope, template.id);
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(path);
}

/** Replaces a template's name and content, if it hasn't changed since the page was read. */
export async function updateWorkTemplateAction(
  ref: WorkScope & { templateId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    templatePath(ref, ref.templateId),
  );
  const values = valuesOf(form);
  const parsed = templateOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await updateWorkTemplate(
      session.accessToken,
      ref.organizationId,
      ref.templateId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Archives a template: no more work is made from it. */
export async function archiveWorkTemplateAction(
  ref: WorkScope & { templateId: string },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    templatePath(ref, ref.templateId),
  );
  try {
    await archiveWorkTemplate(
      session.accessToken,
      ref.organizationId,
      ref.templateId,
    );
  } catch (error) {
    return { error: ergonMessageOf(error) };
  }
  refresh();
  return {};
}

/**
 * Makes work from a template, then opens it: in the scope's project, or,
 * from the organization's pages, in the project chosen (or outside any).
 */
export async function workFromTemplateAction(
  ref: WorkScope & { templateId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    templatePath(ref, ref.templateId),
  );
  const values = valuesOf(form);
  const parsed = fromTemplateOf(
    ref.projectId ? { ...values, project: ref.projectId } : values,
  );
  if ("error" in parsed) return { error: parsed.error, values };
  let path: string;
  try {
    const item = await createWorkFromTemplate(
      session.accessToken,
      ref.organizationId,
      ref.templateId,
      parsed.request,
    );
    path = workItemPath(item);
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(path);
}
