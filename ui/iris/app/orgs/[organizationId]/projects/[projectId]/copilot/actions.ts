"use server";

import { cancelTask, retryTask, reviewArtifact } from "@/lib/api/hephaestus";
import { messageOf } from "@/lib/api/messages";
import { createKnowledgeItem } from "@/lib/api/seshat";
import { requireOrganization } from "@/lib/auth/current";
import {
  copilotReviewOf,
  copilotTaskActionOf,
  knowledgeDraftOf,
  type CopilotTaskAction,
} from "@/lib/copilot";

import type { ProjectRef } from "../actions";

/**
 * The copilot's Server Functions (docs/interaction.md, "Built: the
 * copilot"): saving what it drafted, and the task actions and draft
 * decisions it proposed, once the person clicked, with the person's own
 * token. Hephaestus decides whether they may (`task:cancel`, `task:create`,
 * `task:approve`) and whether the task's state allows it.
 */

const projectPath = ({ organizationId, projectId }: ProjectRef) =>
  `/orgs/${organizationId}/projects/${projectId}`;

/** Saves a knowledge item the copilot drafted, once the person clicked Save. */
export async function saveCopilotKnowledgeAction(
  ref: ProjectRef,
  draft: unknown,
): Promise<{ id: string; href: string } | { error: string }> {
  const session = await requireOrganization(ref.organizationId, projectPath(ref));
  const parsed = knowledgeDraftOf(draft);
  if ("error" in parsed) return parsed;
  try {
    const { id } = await createKnowledgeItem(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      parsed.request,
    );
    return { id, href: `${projectPath(ref)}/knowledge/${id}` };
  } catch (error) {
    return {
      error: messageOf(error, {
        FORBIDDEN:
          "Your role in this project doesn't allow writing knowledge: that needs editor or above.",
        PROJECT_ARCHIVED: "The project is archived.",
        ORGANIZATION_SUSPENDED: "The organization is suspended.",
      }),
    };
  }
}

const TASK_REFUSALS = {
  FORBIDDEN: "Your role in this project doesn't allow that.",
  NOT_FOUND: "There's no such task in this project.",
  TASK_INVALID_TRANSITION: "The task's state doesn't allow that any more.",
  ARTIFACT_NOT_DRAFT: "That draft has been decided already.",
  PROJECT_ARCHIVED: "The project is archived.",
  ORGANIZATION_SUSPENDED: "The organization is suspended.",
};

/** Cancels or retries a task the copilot proposed, once the person confirmed it. */
export async function copilotTaskAction(
  ref: ProjectRef,
  action: CopilotTaskAction,
  args: unknown,
): Promise<{ status: string; href: string } | { error: string }> {
  const session = await requireOrganization(ref.organizationId, projectPath(ref));
  const parsed = copilotTaskActionOf(args);
  if ("error" in parsed) return parsed;
  try {
    const task = await (action === "cancel" ? cancelTask : retryTask)(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      parsed.taskId,
    );
    return { status: task.status, href: `${projectPath(ref)}/tasks/${task.id}` };
  } catch (error) {
    return { error: messageOf(error, TASK_REFUSALS) };
  }
}

/** Approves, rejects or sends back a draft the copilot proposed deciding, as the person confirmed it. */
export async function copilotReviewAction(
  ref: ProjectRef,
  args: unknown,
): Promise<{ status: string; href: string } | { error: string }> {
  const session = await requireOrganization(ref.organizationId, projectPath(ref));
  const parsed = copilotReviewOf(args);
  if ("error" in parsed) return parsed;
  try {
    const artifact = await reviewArtifact(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      parsed.taskId,
      parsed.artifactId,
      parsed.decision,
      parsed.body,
    );
    return { status: artifact.status, href: `${projectPath(ref)}/tasks/${parsed.taskId}` };
  } catch (error) {
    return {
      error: messageOf(error, {
        ...TASK_REFUSALS,
        FORBIDDEN: "Your role in this project doesn't allow deciding on drafts.",
        TASK_REVIEW_ROUNDS_EXHAUSTED:
          "This task has had its review rounds: approve or reject it now.",
      }),
    };
  }
}
