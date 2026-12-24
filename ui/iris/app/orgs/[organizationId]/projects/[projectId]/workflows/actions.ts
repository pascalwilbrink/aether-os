"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState } from "@/app/components/action-forms";
import { ApiError } from "@/lib/api/http";
import {
  archiveWorkflow,
  cancelWorkflowRun,
  createWorkflow,
  createWorkflowVersion,
  decideWorkflowApproval,
  publishWorkflowVersion,
  startWorkflowRun,
  updateWorkflow,
  updateWorkflowVersion,
} from "@/lib/api/kairos";
import { messageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import {
  definitionFromText,
  definitionProblemLines,
  inputsFromText,
} from "@/lib/workflows";

import type { FormState, ProjectRef } from "../actions";

type WorkflowRef = ProjectRef & { workflowId: string };

/** What the definition editor shows after a save: Kairos's problems, a line each. */
export interface DefinitionFormState extends FormState {
  problems?: string[];
  saved?: string;
}

const workflowsPath = ({ organizationId, projectId }: ProjectRef) =>
  `/orgs/${organizationId}/projects/${projectId}/workflows`;

const kairosMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "Only the project's admins (the organization's owners and admins) manage workflows.",
    PROJECT_ARCHIVED: "The project is archived.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    WORKFLOW_ARCHIVED: "The workflow is archived.",
    WORKFLOW_NOT_PUBLISHED:
      "Publish a version first: runs start the published one.",
    WORKFLOW_VERSION_NOT_DRAFT:
      "That version isn't a draft any more; reload the page.",
    VERSION_MISMATCH: "It changed since this page was loaded; reload it.",
    WORKFLOW_RUN_ENDED: "The run has already ended.",
    WORKFLOW_STEP_NOT_WAITING: "The approval was already decided.",
  });

/** Creates a workflow (`automation:manage`), then opens it to write its first version. */
export async function createWorkflowAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    workflowsPath(ref),
  );
  const values = valuesOf(form);
  const name = values.name?.trim() ?? "";
  if (!name) return { error: "Give it a name.", values };
  let id: string;
  try {
    id = (
      await createWorkflow(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        {
          name,
          description: values.description?.trim() || undefined,
        },
      )
    ).id;
  } catch (error) {
    return { error: kairosMessageOf(error), values };
  }
  redirect(`${workflowsPath(ref)}/${id}`);
}

/** Renames a workflow or changes what it's about. */
export async function updateWorkflowAction(
  ref: WorkflowRef & { version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}`,
  );
  const values = valuesOf(form);
  const name = values.name?.trim() ?? "";
  if (!name) return { error: "Give it a name.", values };
  try {
    await updateWorkflow(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.workflowId,
      ref.version,
      { name, description: values.description?.trim() ?? "" },
    );
  } catch (error) {
    return { error: kairosMessageOf(error), values };
  }
  refresh();
  return {};
}

/**
 * Saves the editor's definition: the draft changed in place (`draftId`,
 * at its `draftVersion`), or a new draft; with `publish` checked, then
 * publishes it. Kairos's problems come back a line each.
 */
export async function saveDefinitionAction(
  ref: WorkflowRef & { draftId: string | null; draftVersion: number | null },
  _state: DefinitionFormState,
  form: FormData,
): Promise<DefinitionFormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}`,
  );
  const values = valuesOf(form);
  const parsed = definitionFromText(values.definition ?? "");
  if ("error" in parsed) return { error: parsed.error, values };
  const token = session.accessToken;
  let saved;
  try {
    saved =
      ref.draftId && ref.draftVersion !== null
        ? await updateWorkflowVersion(
            token,
            ref.organizationId,
            ref.projectId,
            ref.workflowId,
            ref.draftId,
            ref.draftVersion,
            parsed.definition,
          )
        : await createWorkflowVersion(
            token,
            ref.organizationId,
            ref.projectId,
            ref.workflowId,
            parsed.definition,
          );
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 400 &&
      error.errors.length
    ) {
      return {
        error: "Kairos found problems in the definition:",
        problems: definitionProblemLines(error.errors),
        values,
      };
    }
    return { error: kairosMessageOf(error), values };
  }
  if (values.publish === "on") {
    try {
      await publishWorkflowVersion(
        token,
        ref.organizationId,
        ref.projectId,
        ref.workflowId,
        saved.id,
        saved.version,
      );
    } catch (error) {
      refresh();
      return {
        error: `Saved as draft version ${saved.number}, but not published: ${kairosMessageOf(error)}`,
      };
    }
  }
  refresh();
  return {
    saved:
      values.publish === "on"
        ? `Version ${saved.number} is published.`
        : `Saved as draft version ${saved.number}.`,
  };
}

/** Publishes a draft; the version published before is deprecated. */
export async function publishVersionAction(
  ref: WorkflowRef & { versionId: string; version: number },
): Promise<ActionState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}`,
  );
  try {
    await publishWorkflowVersion(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.workflowId,
      ref.versionId,
      ref.version,
    );
  } catch (error) {
    return { error: kairosMessageOf(error) };
  }
  refresh();
  return {};
}

export async function archiveWorkflowAction(
  ref: WorkflowRef & { version: number },
): Promise<ActionState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}`,
  );
  try {
    await archiveWorkflow(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.workflowId,
      ref.version,
    );
  } catch (error) {
    return { error: kairosMessageOf(error) };
  }
  refresh();
  return {};
}

/** Starts the published version by hand, then opens the run. */
export async function startRunAction(
  ref: WorkflowRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}`,
  );
  const values = valuesOf(form);
  const parsed = inputsFromText(values.inputs ?? "");
  if ("error" in parsed) return { error: parsed.error, values };
  let runId: string;
  try {
    runId = (
      await startWorkflowRun(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        ref.workflowId,
        {
          inputs: parsed.inputs,
          serviceAccountId: values.serviceAccountId || undefined,
          repositoryLinkId: values.repositoryLinkId || undefined,
        },
      )
    ).id;
  } catch (error) {
    return { error: kairosMessageOf(error), values };
  }
  redirect(`${workflowsPath(ref)}/${ref.workflowId}/runs/${runId}`);
}

export async function cancelRunAction(
  ref: WorkflowRef & { runId: string; version: number },
): Promise<ActionState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}/runs/${ref.runId}`,
  );
  try {
    await cancelWorkflowRun(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.workflowId,
      ref.runId,
      ref.version,
    );
  } catch (error) {
    return { error: kairosMessageOf(error) };
  }
  refresh();
  return {};
}

/** Approves or rejects a run's waiting approval (`task:approve`), with an optional comment. */
export async function decideApprovalAction(
  ref: WorkflowRef & { runId: string; stepRunId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${workflowsPath(ref)}/${ref.workflowId}/runs/${ref.runId}`,
  );
  const values = valuesOf(form);
  const decision = values.decision === "reject" ? "reject" : "approve";
  try {
    await decideWorkflowApproval(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.workflowId,
      ref.runId,
      ref.stepRunId,
      decision,
      values.comment?.trim() || undefined,
    );
  } catch (error) {
    return {
      error: messageOf(error, {
        FORBIDDEN: "Only the project's approvers decide approvals.",
        WORKFLOW_STEP_NOT_WAITING: "The approval was already decided.",
      }),
      values,
    };
  }
  refresh();
  return {};
}
