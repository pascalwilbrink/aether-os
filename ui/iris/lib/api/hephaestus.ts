import "server-only";

import { config } from "../config";
import type {
  AgentSession,
  AgentSessionMessage,
  CouncilPlan,
  DeliberationRound,
  SessionSynthesis,
  ApiSchema,
  Artifact,
  Execution,
  ExecutionEventPage,
  KnowledgeUse,
  TaskFeedback,
  TaskFeedbackPage,
  Task,
  TaskStatus,
  TaskTemplate,
  TaskTemplateVersion,
} from "./index";
import { ApiError, call } from "./http";

type Page<T> = { items: T[]; nextCursor: string | null };

const hephaestus = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.hephaestusUrl, path, token, init);

const tasksOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/tasks`;

// --- Tasks ---

export function listTasks(
  token: string,
  organizationId: string,
  projectId: string,
  filter: { status?: TaskStatus; cursor?: string; parentTaskId?: string } = {},
) {
  const query = new URLSearchParams({ limit: "50" });
  if (filter.status) query.set("status", filter.status);
  if (filter.parentTaskId) query.set("parentTaskId", filter.parentTaskId);
  if (filter.cursor) query.set("cursor", filter.cursor);
  return hephaestus<Page<Task>>(
    `${tasksOf(organizationId, projectId)}?${query}`,
    token,
  );
}

export const getTask = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) => hephaestus<Task>(`${tasksOf(organizationId, projectId)}/${taskId}`, token);

/**
 * Creates a task. The idempotency key comes from the form, so submitting it
 * twice gives the same task.
 */
export const createTask = (
  token: string,
  organizationId: string,
  projectId: string,
  body: ApiSchema<"CreateTaskRequest">,
  idempotencyKey: string,
) =>
  hephaestus<Task>(tasksOf(organizationId, projectId), token, {
    method: "POST",
    body,
    headers: { "idempotency-key": idempotencyKey },
  });

export const cancelTask = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<Task>(
    `${tasksOf(organizationId, projectId)}/${taskId}/cancel`,
    token,
    { method: "POST" },
  );

export const retryTask = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<Task>(
    `${tasksOf(organizationId, projectId)}/${taskId}/retry`,
    token,
    { method: "POST" },
  );

/** What an execution did after `after` (docs/tasks.md, Activity), oldest first. */
export const listExecutionEvents = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
  executionId: string,
  after = 0,
  limit = 500,
) =>
  hephaestus<ExecutionEventPage>(
    `${tasksOf(organizationId, projectId)}/${taskId}/executions/${executionId}/events?after=${after}&limit=${limit}`,
    token,
  );

/** Where an execution's activity is streamed (server-sent events), for Iris's route to pass on. */
export const executionEventsStreamUrl = (
  organizationId: string,
  projectId: string,
  taskId: string,
  executionId: string,
) =>
  new URL(
    `${tasksOf(organizationId, projectId)}/${taskId}/executions/${executionId}/events/stream`,
    config.hephaestusUrl,
  );

export const listExecutions = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<Page<Execution>>(
    `${tasksOf(organizationId, projectId)}/${taskId}/executions?limit=50`,
    token,
  );

// --- Artifacts and reviews ---

export const listArtifacts = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<Page<Artifact>>(
    `${tasksOf(organizationId, projectId)}/${taskId}/artifacts?limit=100`,
    token,
  );

/** The knowledge the task's executions used, in the order first used (at most 500). */
export async function listKnowledgeUsed(
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
): Promise<KnowledgeUse[]> {
  const items: KnowledgeUse[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const found: Page<KnowledgeUse> = await hephaestus<Page<KnowledgeUse>>(
      `${tasksOf(organizationId, projectId)}/${taskId}/knowledge-used?limit=100${query}`,
      token,
    );
    items.push(...found.items);
    cursor = found.nextCursor;
    if (!cursor) break;
  }
  return items;
}

// --- Ratings of a task's result (docs/outcomes.md, Feedback) ---

/** The task's ratings, newest first, with how many were good and bad. */
export const listTaskFeedback = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<TaskFeedbackPage>(
    `${tasksOf(organizationId, projectId)}/${taskId}/feedback?limit=20`,
    token,
  );

/** The signed-in person's rating of the task, or null. */
export async function getMyTaskFeedback(
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
): Promise<TaskFeedback | null> {
  try {
    return await hephaestus<TaskFeedback>(
      `${tasksOf(organizationId, projectId)}/${taskId}/feedback/mine`,
      token,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export const rateTask = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
  body: ApiSchema<"TaskFeedbackRequest">,
) =>
  hephaestus<TaskFeedback>(
    `${tasksOf(organizationId, projectId)}/${taskId}/feedback/mine`,
    token,
    { method: "PUT", body },
  );

export const withdrawTaskFeedback = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<void>(
    `${tasksOf(organizationId, projectId)}/${taskId}/feedback/mine`,
    token,
    { method: "DELETE" },
  );

export type ReviewDecision = "approve" | "reject" | "request-changes";

export const reviewArtifact = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
  artifactId: string,
  decision: ReviewDecision,
  body: ApiSchema<"ReviewDecisionRequest"> | ApiSchema<"RequestChangesRequest">,
) =>
  hephaestus<Artifact>(
    `${tasksOf(organizationId, projectId)}/${taskId}/artifacts/${artifactId}/${decision}`,
    token,
    {
      method: "POST",
      body,
    },
  );

// --- Task templates ---

/** What a project sees: its own templates and the organization's. */
export const listTaskTemplates = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  hephaestus<Page<TaskTemplate>>(
    `/v1/organizations/${organizationId}/task-templates?projectId=${projectId}&limit=100`,
    token,
  );

/** The organization-wide templates (every project sees them). */
export const listOrganizationTaskTemplates = (
  token: string,
  organizationId: string,
) =>
  hephaestus<Page<TaskTemplate>>(
    `/v1/organizations/${organizationId}/task-templates?limit=100`,
    token,
  );

export const getTaskTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
) =>
  hephaestus<TaskTemplate>(
    `/v1/organizations/${organizationId}/task-templates/${templateId}`,
    token,
  );

export const getTaskTemplateVersion = (
  token: string,
  organizationId: string,
  templateId: string,
  version: number,
) =>
  hephaestus<TaskTemplateVersion>(
    `/v1/organizations/${organizationId}/task-templates/${templateId}/versions/${version}`,
    token,
  );

/** A template and its first version (organization-wide without `projectId`). */
export const createTaskTemplate = (
  token: string,
  organizationId: string,
  body: ApiSchema<"CreateTaskTemplateRequest">,
) =>
  hephaestus<TaskTemplate>(
    `/v1/organizations/${organizationId}/task-templates`,
    token,
    { method: "POST", body },
  );

/** Editing a template: its next version (earlier ones never change). */
export const createTaskTemplateVersion = (
  token: string,
  organizationId: string,
  templateId: string,
  body: ApiSchema<"TaskTemplateContent">,
) =>
  hephaestus<TaskTemplateVersion>(
    `/v1/organizations/${organizationId}/task-templates/${templateId}/versions`,
    token,
    { method: "POST", body },
  );

/** No new tasks from it; tasks and templates that pinned a version keep it. */
export const archiveTaskTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
) =>
  hephaestus<TaskTemplate>(
    `/v1/organizations/${organizationId}/task-templates/${templateId}/archive`,
    token,
    { method: "POST" },
  );

export const createTaskFromTemplate = (
  token: string,
  organizationId: string,
  projectId: string,
  templateId: string,
  body: ApiSchema<"CreateTaskFromTemplateRequest">,
  idempotencyKey: string,
) =>
  hephaestus<Task>(
    `/v1/organizations/${organizationId}/projects/${projectId}/task-templates/${templateId}/tasks`,
    token,
    { method: "POST", body, headers: { "idempotency-key": idempotencyKey } },
  );

// --- A task tree's budget: Pylon's, through any task of the tree (Hephaestus checks the task) ---

type Budget = ApiSchema<"BudgetResponse">;

/** The budget of the task's tree (its top-level task's). */
export const getTaskTreeBudget = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
) =>
  hephaestus<Budget>(
    `${tasksOf(organizationId, projectId)}/${taskId}/budget`,
    token,
  );

export const setTaskTreeBudget = (
  token: string,
  organizationId: string,
  projectId: string,
  taskId: string,
  limitUsd: string | null,
) =>
  hephaestus<Budget>(
    `${tasksOf(organizationId, projectId)}/${taskId}/budget`,
    token,
    {
      method: "PUT",
      body: { limitUsd },
    },
  );

// --- Tool servers (MCP) the organization's agent versions take tools from ---

type ToolServerList = ApiSchema<"ToolServerList">;
const toolServersOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/tool-servers`;

export const listToolServers = (token: string, organizationId: string) =>
  hephaestus<ToolServerList>(toolServersOf(organizationId), token);

// --- Sessions (docs/interaction.md, docs/councils.md) ---

const sessionsOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/sessions`;

/** The person's own sessions in the project, newest first. */
export const listSessions = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  hephaestus<Page<AgentSession>>(
    `${sessionsOf(organizationId, projectId)}?limit=50`,
    token,
  );

/** Starts a session with an agent or a council (exactly one of them). */
export const createSession = (
  token: string,
  organizationId: string,
  projectId: string,
  body: ApiSchema<"CreateSessionRequest">,
) =>
  hephaestus<AgentSession>(sessionsOf(organizationId, projectId), token, {
    method: "POST",
    body,
  });

export const getSession = (
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
) =>
  hephaestus<AgentSession>(
    `${sessionsOf(organizationId, projectId)}/${sessionId}`,
    token,
  );

/** The conversation, oldest first: up to `max` messages, page by page. */
export async function listSessionMessages(
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
  max = 500,
): Promise<AgentSessionMessage[]> {
  const messages: AgentSessionMessage[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page: Page<AgentSessionMessage> = await hephaestus(
      `${sessionsOf(organizationId, projectId)}/${sessionId}/messages?${query}`,
      token,
    );
    messages.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && messages.length < max);
  return messages;
}

/** A council session's deliberation rounds, oldest first (at most 10 a session). */
export async function listDeliberationRounds(
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
): Promise<DeliberationRound[]> {
  const page: Page<DeliberationRound> = await hephaestus(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/rounds?limit=100`,
    token,
  );
  return page.items;
}

/** A council session's syntheses, oldest first. */
export async function listSessionSyntheses(
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
): Promise<SessionSynthesis[]> {
  const page: Page<SessionSynthesis> = await hephaestus(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/syntheses?limit=100`,
    token,
  );
  return page.items;
}

/** A council session's plans, oldest first. */
export async function listCouncilPlans(
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
): Promise<CouncilPlan[]> {
  const page: Page<CouncilPlan> = await hephaestus(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/plans?limit=100`,
    token,
  );
  return page.items;
}

export type PlanDecision = "approve" | "reject" | "request-changes";

/** Approves (making its tasks, with the council's delegation), rejects or sends back a proposed plan. */
export const decideCouncilPlan = (
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
  planId: string,
  decision: PlanDecision,
  body:
    | ApiSchema<"ApproveCouncilPlanRequest">
    | ApiSchema<"RejectCouncilPlanRequest">
    | ApiSchema<"RequestCouncilPlanChangesRequest">,
) =>
  hephaestus<CouncilPlan>(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/plans/${planId}/${decision}`,
    token,
    { method: "POST", body },
  );

export const setSessionMode = (
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
  mode: NonNullable<AgentSession["mode"]>,
) =>
  hephaestus<AgentSession>(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/mode`,
    token,
    { method: "POST", body: { mode } },
  );

export const endSession = (
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
) =>
  hephaestus<AgentSession>(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/end`,
    token,
    { method: "POST" },
  );

/** Where a session's AG-UI endpoint is (the run route streams from it). */
export const sessionRunsUrl = (
  organizationId: string,
  projectId: string,
  sessionId: string,
) =>
  new URL(
    `${sessionsOf(organizationId, projectId)}/${sessionId}/runs`,
    config.hephaestusUrl,
  );

// --- Claude Code routines (`docs/routines.md`) ---

export type RoutineCredential = ApiSchema<"RoutineCredentialResponse">;

const routineCredentialOf = (organizationId: string, routineId: string) =>
  `/v1/organizations/${organizationId}/routine-credentials/${encodeURIComponent(routineId)}`;

/** Whether the signed-in person has stored the routine's token (never the token). */
export const getRoutineCredential = (
  token: string,
  organizationId: string,
  routineId: string,
) =>
  hephaestus<RoutineCredential>(
    routineCredentialOf(organizationId, routineId),
    token,
  );

/** Stores the person's own token for their routine (kept in OpenBao). */
export const setRoutineCredential = (
  token: string,
  organizationId: string,
  routineId: string,
  value: string,
) =>
  hephaestus<RoutineCredential>(
    routineCredentialOf(organizationId, routineId),
    token,
    { method: "PUT", body: { token: value } },
  );

export const deleteRoutineCredential = (
  token: string,
  organizationId: string,
  routineId: string,
) =>
  hephaestus<void>(routineCredentialOf(organizationId, routineId), token, {
    method: "DELETE",
  });
