"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { BudgetFormState } from "@/app/components/budget";
import type { ApiSchema } from "@/lib/api";
import {
  cancelTask,
  createTask,
  createTaskFromTemplate,
  rateTask,
  retryTask,
  reviewArtifact,
  setTaskTreeBudget,
  type ReviewDecision,
  withdrawTaskFeedback,
} from "@/lib/api/hephaestus";
import { requestSkillExtraction } from "@/lib/api/agora";
import { setProjectBudget } from "@/lib/api/pylon";
import { ApiError } from "@/lib/api/http";
import { uploadFile } from "@/lib/api/loculus";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { linkRepository, unlinkRepository } from "@/lib/api/proxenos";
import { requireOrganization } from "@/lib/auth/current";
import { parseLimit } from "@/lib/budgets";
import { contentTypeFor, inputFilesProblem, pickedFiles } from "@/lib/files";
import { valuesOf } from "@/lib/forms";
import { briefFromForm } from "@/lib/task-brief";
import { scaffoldFromForm } from "@/lib/scaffolds";
import { taskContextOf } from "@/lib/tasks";

/** What a form shows after a failed submit. */
export interface FormState {
  error?: string;
  /** Said after it worked, when the page stays. */
  notice?: string;
  /** What was submitted, shown again after a refused submit. */
  values?: Record<string, string>;
}

/** Where a project's pages live. */
export interface ProjectRef {
  organizationId: string;
  projectId: string;
}

const projectPath = ({ organizationId, projectId }: ProjectRef) =>
  `/orgs/${organizationId}/projects/${projectId}`;

const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();

const messageOf = (error: unknown, byCode: Record<string, string> = {}) =>
  baseMessageOf(error, {
    FORBIDDEN: "You aren't allowed to do that in this project.",
    ...byCode,
  });

/**
 * Creates a task, then opens it. Every Server Function checks the session
 * itself: it's an endpoint of its own. The idempotency key comes from the
 * rendered form, so a double submit gives the same task.
 */
export async function createTaskAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const budget = parseLimit(text(form, "budgetUsd"));
  if ("error" in budget) {
    return { error: budget.error, values: valuesOf(form) };
  }
  const values = { ...valuesOf(form), context: contextIdsOf(form).join(",") };
  const context = taskContextOf(contextIdsOf(form));
  if ("error" in context) {
    return { error: context.error, values };
  }
  const brief = briefFromForm(values);
  if ("error" in brief) {
    return { error: brief.error, values };
  }
  const scaffold = scaffoldFromForm(values as Record<string, string>);
  if ("error" in scaffold) {
    return { error: scaffold.error, values };
  }
  const picked = pickedFiles<File>(form.getAll("inputFiles"));
  const problem = inputFilesProblem(picked);
  if (problem) {
    return { error: problem, values };
  }
  let taskId: string;
  try {
    // The files first (Loculus, with the person's own token), then the task
    // that starts from them.
    const inputFiles = [];
    for (const file of picked) {
      const uploaded = await uploadFile(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        {
          fileName: file.name,
          contentType: contentTypeFor(file.type),
          bytes: new Uint8Array(await file.arrayBuffer()),
        },
      );
      inputFiles.push({ fileId: uploaded.id });
    }
    taskId = (
      await createTask(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        {
          title: text(form, "title"),
          ...brief.brief,
          agentId: text(form, "agentId"),
          serviceAccountId: text(form, "serviceAccountId"),
          review: { artifactKinds: form.get("review") === "all" ? ["*"] : [] },
          ...repositoryOf(form),
          ...(budget.limitUsd === null ? {} : { budgetUsd: budget.limitUsd }),
          ...(inputFiles.length > 0 ? { inputFiles } : {}),
          ...(context.context.length > 0 ? { context: context.context } : {}),
          ...scaffold,
        },
        text(form, "idempotencyKey"),
      )
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(`${projectPath(ref)}/tasks/${taskId}`);
}

/** The knowledge items checked on the form (`context`). */
const contextIdsOf = (form: FormData) =>
  form.getAll("context").filter((id): id is string => typeof id === "string");

/** The repository link a task works in (`repositoryLinkId`), when one was chosen. */
const repositoryOf = (form: FormData) => {
  const linkId = text(form, "repositoryLinkId");
  return linkId ? { repository: { linkId } } : {};
};

/** Creates a task from a template version, with its inputs. */
export async function createTaskFromTemplateAction(
  ref: ProjectRef & { templateId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const inputs: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (name.startsWith("input:") && String(value).trim()) {
      inputs[name.slice("input:".length)] = String(value).trim();
    }
  }
  const values = { ...valuesOf(form), context: contextIdsOf(form).join(",") };
  const context = taskContextOf(contextIdsOf(form));
  if ("error" in context) {
    return { error: context.error, values };
  }
  const body: ApiSchema<"CreateTaskFromTemplateRequest"> = {
    version: ref.version,
    inputs,
    serviceAccountId: text(form, "serviceAccountId"),
    ...repositoryOf(form),
    // Added to the template's own knowledge.
    ...(context.context.length > 0 ? { context: context.context } : {}),
  };
  let taskId: string;
  try {
    taskId = (
      await createTaskFromTemplate(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        ref.templateId,
        body,
        text(form, "idempotencyKey"),
      )
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(`${projectPath(ref)}/tasks/${taskId}`);
}

/** Cancels a task (and everything under it), or retries a failed one. */
export async function taskAction(
  ref: ProjectRef & { taskId: string; action: "cancel" | "retry" },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  try {
    await (ref.action === "cancel" ? cancelTask : retryTask)(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.taskId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

/** Approves, rejects or sends back a draft (`task:approve`). */
export async function reviewAction(
  ref: ProjectRef & { taskId: string; artifactId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const decision = text(form, "decision") as ReviewDecision;
  const comment = text(form, "comment");
  if (decision === "request-changes" && !comment) {
    return { error: "Say what should change.", values: valuesOf(form) };
  }
  try {
    await reviewArtifact(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.taskId,
      ref.artifactId,
      decision,
      decision === "request-changes"
        ? { comments: [{ body: comment }] }
        : comment
          ? { comment }
          : {},
    );
  } catch (error) {
    return {
      error: messageOf(error, {
        TASK_REVIEW_ROUNDS_EXHAUSTED:
          "This task has had its review rounds: approve or reject it now.",
      }),
      values: valuesOf(form),
    };
  }
  refresh();
  return {};
}

/** Rates a finished task's result, or withdraws the rating (docs/outcomes.md). */
export async function feedbackAction(
  ref: ProjectRef & { taskId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${projectPath(ref)}/tasks/${ref.taskId}`,
  );
  const rating = text(form, "rating");
  const comment = text(form, "comment");
  if (comment.length > 2000) {
    return {
      error: "Keep the comment under 2,000 characters.",
      values: valuesOf(form),
    };
  }
  try {
    if (rating === "withdraw") {
      await withdrawTaskFeedback(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        ref.taskId,
      );
    } else if (rating === "good" || rating === "bad") {
      await rateTask(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        ref.taskId,
        comment ? { rating, comment } : { rating },
      );
    } else {
      return { error: "Choose good or bad.", values: valuesOf(form) };
    }
  } catch (error) {
    return {
      error: messageOf(error, {
        TASK_NOT_FINISHED: "The task can be rated once it has finished.",
      }),
      values: valuesOf(form),
    };
  }
  refresh();
  return {};
}

/**
 * Turn into a skill (docs/skill-evolution.md): asks Agora's curator to
 * propose a skill for an agent from this finished task.
 */
export async function turnIntoSkillAction(
  ref: ProjectRef & { taskId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${projectPath(ref)}/tasks/${ref.taskId}`,
  );
  const agentId = text(form, "agentId");
  const skillId = text(form, "skillId");
  const note = text(form, "note");
  if (!agentId) {
    return {
      error: "Choose the agent the skill is for.",
      values: valuesOf(form),
    };
  }
  if (note.length > 2000) {
    return {
      error: "Keep the note under 2,000 characters.",
      values: valuesOf(form),
    };
  }
  try {
    await requestSkillExtraction(session.accessToken, ref.organizationId, {
      projectId: ref.projectId,
      taskIds: [ref.taskId],
      agentId,
      ...(skillId ? { skillId } : {}),
      ...(note ? { note } : {}),
    });
  } catch (error) {
    return {
      error: messageOf(error, {
        SKILL_EVOLUTION_NOT_CONFIGURED:
          "Skill evolution isn't set up: an owner or admin turns it on, with the curator's template, in Atlas.",
      }),
      values: valuesOf(form),
    };
  }
  return {
    notice:
      "Asked the curator. Its candidate will be among the skill candidates.",
  };
}

// --- The project's repositories (Proxenos; `project:manage` to change them) ---

function repositoryMessageOf(error: unknown): string {
  if (!(error instanceof ApiError) || error.status >= 500) {
    return "GitHub connections can't be changed right now. Try again later.";
  }
  return messageOf(error, {
    FORBIDDEN: "Only the project's admins link and unlink repositories.",
    REPOSITORY_ALREADY_LINKED:
      "That repository is linked to this project already.",
    REPOSITORY_UNAVAILABLE:
      "The GitHub App doesn't cover that repository any more. Sync on the GitHub page.",
    INSTALLATION_NOT_ACTIVE:
      "That repository's GitHub installation is suspended or uninstalled.",
    PROJECT_ARCHIVED: "The project is archived.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
  });
}

/** Links one of the organization's repositories to the project. */
export async function linkRepositoryAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const repositoryId = text(form, "repositoryId");
  if (!repositoryId) {
    return { error: "Choose a repository." };
  }
  try {
    await linkRepository(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      repositoryId,
    );
  } catch (error) {
    return { error: repositoryMessageOf(error), values: valuesOf(form) };
  }
  refresh();
  return {};
}

/** Unlinks a repository: new tasks can't use it; running ones keep their checkout. */
export async function unlinkRepositoryAction(
  ref: ProjectRef & { linkId: string },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  try {
    await unlinkRepository(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.linkId,
    );
  } catch (error) {
    return { error: repositoryMessageOf(error) };
  }
  refresh();
  return {};
}

// --- Budgets: the project's monthly limit (`project:manage`), a task tree's (`task:create`) ---

const budgetMessageOf = (error: unknown, forbidden: string) =>
  messageOf(error, {
    FORBIDDEN: forbidden,
    PROJECT_ARCHIVED: "The project is archived.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
  });

/** Sets (or removes) the project's monthly limit. */
export async function setProjectBudgetAction(
  ref: ProjectRef,
  _state: BudgetFormState,
  form: FormData,
): Promise<BudgetFormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const limit = String(form.get("limit") ?? "");
  const parsed = parseLimit(limit);
  if ("error" in parsed) {
    return { error: parsed.error, limit };
  }
  try {
    await setProjectBudget(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      parsed.limitUsd,
    );
  } catch (error) {
    return {
      error: budgetMessageOf(
        error,
        "Only the project's admins set its budget.",
      ),
      limit,
    };
  }
  refresh();
  return {
    notice: parsed.limitUsd === null ? "The limit is removed." : "Saved.",
  };
}

/** Sets (or removes) the limit of a task's tree; its paused tasks resume once it has room. */
export async function setTaskBudgetAction(
  ref: ProjectRef & { taskId: string },
  _state: BudgetFormState,
  form: FormData,
): Promise<BudgetFormState> {
  const session = await requireOrganization(
    ref.organizationId,
    projectPath(ref),
  );
  const limit = String(form.get("limit") ?? "");
  const parsed = parseLimit(limit);
  if ("error" in parsed) {
    return { error: parsed.error, limit };
  }
  try {
    await setTaskTreeBudget(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.taskId,
      parsed.limitUsd,
    );
  } catch (error) {
    return {
      error: budgetMessageOf(error, "You can't change this task's budget."),
      limit,
    };
  }
  refresh();
  return {
    notice: parsed.limitUsd === null ? "The limit is removed." : "Saved.",
  };
}
