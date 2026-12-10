"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  createWorkAssignment,
  createWorkItem,
  endWorkAssignment,
  transitionWorkItem,
} from "@/lib/api/ergon";
import { messageOf } from "@/lib/api/messages";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import {
  assignmentOf,
  isWorkItemAction,
  newWorkItemOf,
  type WorkItemAction,
} from "@/lib/work";

import type { FormState, ProjectRef } from "../actions";

type WorkItemRef = ProjectRef & { workItemId: string };

const workPath = ({ organizationId, projectId }: ProjectRef) =>
  `/orgs/${organizationId}/projects/${projectId}/work`;

const ergonMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "Your role in this project doesn't allow that: changing work needs editor or above.",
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
  });

/** Creates a work item in the project (and its department), then opens it. */
export async function createWorkItemAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, workPath(ref));
  const values = valuesOf(form);
  let id: string;
  try {
    const project = await getProject(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
    );
    const parsed = newWorkItemOf(
      values,
      ref.projectId,
      project.departmentId ?? null,
    );
    if ("error" in parsed) return { error: parsed.error, values };
    id = (
      await createWorkItem(
        session.accessToken,
        ref.organizationId,
        parsed.request,
      )
    ).id;
  } catch (error) {
    return { error: ergonMessageOf(error), values };
  }
  redirect(`${workPath(ref)}/${id}`);
}

/** Moves the work item on (`plan`, `start`, `approve`, …), if it hasn't changed since the page was read. */
export async function transitionWorkItemAction(
  ref: WorkItemRef & { version: number; action: WorkItemAction },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workPath(ref)}/${ref.workItemId}`,
  );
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
  const session = await requireOrganization(
    ref.organizationId,
    `${workPath(ref)}/${ref.workItemId}`,
  );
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
  const session = await requireOrganization(
    ref.organizationId,
    `${workPath(ref)}/${ref.workItemId}`,
  );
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
