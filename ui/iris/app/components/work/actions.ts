"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  createWorkAssignment,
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
  assignmentOf,
  dependencyOf,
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
