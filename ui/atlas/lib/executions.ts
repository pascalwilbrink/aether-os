/**
 * The Executions page: what's going on across the organization's active
 * projects (Hephaestus's tasks and Kairos's workflow runs), what waits on a
 * person (results to review, tasks paused on a budget) and what failed in
 * the last week. Tested (`executions.test.ts`).
 */

type TaskStatus =
  | "blocked"
  | "queued"
  | "provisioning"
  | "running"
  | "verifying"
  | "awaiting_review"
  | "waiting"
  | "paused"
  | "delivering"
  | "succeeded"
  | "failed"
  | "cancelled";

type FailureReason =
  | "agent_failed"
  | "verification_failed"
  | "rejected"
  | "timeout"
  | "budget_exceeded"
  | "infrastructure"
  | "subtask_failed"
  | "access_denied"
  | "policy_denied"
  | "scaffold_failed";

type BudgetScope = "organization" | "project" | "agent" | "task_tree";

interface TaskLike {
  id: string;
  projectId: string;
  parentTaskId: string | null;
  topLevelTaskId: string;
  title: string;
  agentId: string;
  requestedBy: string;
  status: TaskStatus;
  pausedFor: BudgetScope | null;
  failureReason: FailureReason | null;
  attempt: number;
  workContext: unknown;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

interface WorkflowRunLike {
  id: string;
  workflowId: string;
  workflowVersionNumber: number;
  automationId: string | null;
  status: "running" | "succeeded" | "failed" | "cancelled";
  currentStep: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionNames {
  projects: Map<string, string>;
  agents: Map<string, string>;
  /** People and service accounts, by `sub`. */
  principals: Map<string, string>;
  workflows: Map<string, { name: string; projectId: string }>;
}

export const TASK_STATUS: Record<
  TaskStatus,
  { label: string; tone: "good" | "warn" | "bad" | "info" | "muted" }
> = {
  blocked: { label: "Blocked", tone: "muted" },
  queued: { label: "Queued", tone: "muted" },
  provisioning: { label: "Starting", tone: "info" },
  running: { label: "Running", tone: "info" },
  verifying: { label: "Checking", tone: "info" },
  waiting: { label: "Waiting on subtasks", tone: "info" },
  delivering: { label: "Delivering", tone: "info" },
  awaiting_review: { label: "Waiting for review", tone: "warn" },
  paused: { label: "Paused", tone: "warn" },
  succeeded: { label: "Succeeded", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

export const FAILURE_REASONS: Record<FailureReason, string> = {
  agent_failed: "the agent failed",
  verification_failed: "its checks failed",
  rejected: "its result was rejected",
  timeout: "it timed out",
  budget_exceeded: "a budget ran out",
  infrastructure: "an infrastructure error",
  subtask_failed: "a subtask failed",
  access_denied: "its service account was refused a token",
  policy_denied: "policy denied it",
  scaffold_failed: "its scaffold couldn't be written",
};

const BUDGETS: Record<BudgetScope, string> = {
  organization: "the organization's monthly budget",
  project: "the project's monthly budget",
  agent: "the agent's monthly budget",
  task_tree: "the task tree's budget",
};

const ACTIVE: TaskStatus[] = [
  "blocked",
  "queued",
  "provisioning",
  "running",
  "verifying",
  "waiting",
  "delivering",
];
const DAY = 24 * 60 * 60 * 1000;

export interface TaskRow {
  id: string;
  title: string;
  project: { id: string; name: string };
  agent: string;
  startedBy: string;
  status: TaskStatus;
  subtask: boolean;
  /** For a top-level task going on: its subtasks going on too. */
  activeSubtasks: number;
  forWork: boolean;
  attempt: number;
  pausedFor: string | null;
  failure: string | null;
  failureReason: FailureReason | null;
  /** When it got to where it is (its last change), or finished. */
  since: string;
  createdAt: string;
}

export interface RunRow {
  id: string;
  workflowId: string;
  workflow: string;
  project: { id: string; name: string };
  version: number;
  step: string | null;
  byAutomation: boolean;
  since: string;
}

/** Tasks loaded more than once (a status list and the newest) count once. */
export function uniqueTasks<T extends { id: string }>(lists: T[][]): T[] {
  const seen = new Map<string, T>();
  for (const task of lists.flat()) seen.set(task.id, task);
  return [...seen.values()];
}

function taskRow(
  task: TaskLike,
  names: ExecutionNames,
  activeSubtasks: number,
): TaskRow {
  return {
    id: task.id,
    title: task.title,
    project: {
      id: task.projectId,
      name: names.projects.get(task.projectId) ?? "A project",
    },
    agent: names.agents.get(task.agentId) ?? "An agent",
    startedBy: names.principals.get(task.requestedBy) ?? "Someone",
    status: task.status,
    subtask: task.parentTaskId !== null,
    activeSubtasks,
    forWork: task.workContext !== null && task.workContext !== undefined,
    attempt: task.attempt,
    pausedFor: task.pausedFor ? BUDGETS[task.pausedFor] : null,
    failure: task.failureReason ? FAILURE_REASONS[task.failureReason] : null,
    failureReason: task.failureReason,
    since: task.finishedAt ?? task.updatedAt,
    createdAt: task.createdAt,
  };
}

export function executions(
  tasks: TaskLike[],
  runs: WorkflowRunLike[],
  names: ExecutionNames,
  now: Date,
) {
  const lately = (task: TaskLike) =>
    task.finishedAt !== null &&
    now.getTime() - Date.parse(task.finishedAt) < 7 * DAY;
  const activeSubtasks = new Map<string, number>();
  for (const task of tasks) {
    if (task.parentTaskId !== null && ACTIVE.includes(task.status)) {
      activeSubtasks.set(
        task.topLevelTaskId,
        (activeSubtasks.get(task.topLevelTaskId) ?? 0) + 1,
      );
    }
  }
  const row = (task: TaskLike) =>
    taskRow(task, names, activeSubtasks.get(task.id) ?? 0);
  const oldestFirst = (a: TaskRow, b: TaskRow) =>
    a.since.localeCompare(b.since);
  const newestFirst = (a: TaskRow, b: TaskRow) =>
    b.since.localeCompare(a.since);

  return {
    /** Results to review and tasks paused on a budget, subtasks too, longest waiting first. */
    needsPerson: tasks
      .filter(
        (task) => task.status === "awaiting_review" || task.status === "paused",
      )
      .map(row)
      .sort(oldestFirst),
    /** Top-level tasks going on, longest going first. */
    going: tasks
      .filter(
        (task) => task.parentTaskId === null && ACTIVE.includes(task.status),
      )
      .map(row)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    runs: runs
      .filter((run) => run.status === "running")
      .map((run) => {
        const workflow = names.workflows.get(run.workflowId);
        const projectId = workflow?.projectId ?? "";
        return {
          id: run.id,
          workflowId: run.workflowId,
          workflow: workflow?.name ?? "A workflow",
          project: {
            id: projectId,
            name: names.projects.get(projectId) ?? "A project",
          },
          version: run.workflowVersionNumber,
          step: run.currentStep,
          byAutomation: run.automationId !== null,
          since: run.createdAt,
        };
      })
      .sort((a, b) => a.since.localeCompare(b.since)),
    /** Top-level tasks that failed in the last week, newest first. */
    failed: tasks
      .filter(
        (task) =>
          task.parentTaskId === null &&
          task.status === "failed" &&
          lately(task),
      )
      .map(row)
      .sort(newestFirst),
    succeededThisWeek: tasks.filter(
      (task) =>
        task.parentTaskId === null &&
        task.status === "succeeded" &&
        lately(task),
    ).length,
  };
}

export type Executions = ReturnType<typeof executions>;

export function executionAttention(found: Executions, now: Date) {
  const reviews = found.needsPerson.filter(
    (task) =>
      task.status === "awaiting_review" &&
      now.getTime() - Date.parse(task.since) >= 2 * DAY,
  );
  const paused = new Map<string, number>();
  for (const task of found.needsPerson) {
    if (task.status === "paused" && task.pausedFor)
      paused.set(task.pausedFor, (paused.get(task.pausedFor) ?? 0) + 1);
  }
  const reasons = new Map<string, number>();
  for (const task of found.failed) {
    if (task.failure)
      reasons.set(task.failure, (reasons.get(task.failure) ?? 0) + 1);
  }
  const tasks = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;
  return [
    ...(reviews.length
      ? [
          {
            key: "reviews",
            text: `${tasks(reviews.length)} ${reviews.length === 1 ? "has" : "have"} waited two days or more for someone to review the result.`,
          },
        ]
      : []),
    ...[...paused].map(([budget, n]) => ({
      key: `paused:${budget}`,
      text: `${tasks(n)} paused because ${budget} ran out; they go on when it has room again.`,
    })),
    ...[...reasons]
      .sort((a, b) => b[1] - a[1])
      .map(([reason, n]) => ({
        key: `failed:${reason}`,
        text: `${tasks(n)} failed in the last week because ${reason}.`,
      })),
  ];
}
