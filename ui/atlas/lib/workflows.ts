/**
 * The Workflows page: every active project's Kairos workflows, what's
 * published, drafts waiting, their runs (running, waiting on an approval,
 * failed lately) and what needs attention. Tested (`workflows.test.ts`).
 */

type StepType =
  | "task"
  | "wait"
  | "approval"
  | "event"
  | "branch"
  | "end"
  | "work";
type RunStatus = "running" | "succeeded" | "failed" | "cancelled";

interface WorkflowLike {
  id: string;
  projectId: string;
  name: string;
  description: string;
  status: "active" | "archived";
  publishedVersionId: string | null;
  updatedAt: string;
}

interface VersionLike {
  id: string;
  number: number;
  status: "draft" | "published" | "deprecated";
  definition: { start: string; steps: Record<string, { type: StepType }> };
  publishedAt: string | null;
}

interface RunLike {
  id: string;
  workflowVersionId: string;
  workflowVersionNumber: number;
  automationId: string | null;
  workItemId: string | null;
  status: RunStatus;
  currentStep: string | null;
  failure: { code: string; message: string; stepKey: string | null } | null;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
}

/** A workflow's versions and runs, as the page loaded them. */
export interface WorkflowData {
  versions: VersionLike[];
  /** The newest runs, whatever their status. */
  recent: RunLike[];
  /** Its running runs. */
  running: RunLike[];
}

/** A run that's waiting for a person (an approval step) or for something else. */
export interface WaitingRun {
  id: string;
  versionNumber: number;
  stepKey: string;
  stepType: StepType | null;
  since: string;
}

export interface WorkflowRow {
  id: string;
  name: string;
  description: string;
  project: { id: string; name: string };
  status: "active" | "archived";
  published: {
    number: number;
    steps: number;
    stepTypes: [StepType, number][];
    publishedAt: string | null;
  } | null;
  /** The newest draft's number, waiting to be published. */
  draft: number | null;
  running: WaitingRun[];
  lastRun: {
    id: string;
    status: RunStatus;
    at: string;
    failure: string | null;
  } | null;
  /** Runs that failed in the last week (of the newest loaded). */
  failedLately: number;
  /** Whether automations start it (some of its newest runs came from one). */
  startedByAutomations: boolean;
  updatedAt: string;
}

const DAY = 24 * 60 * 60 * 1000;
const STEP_ORDER: StepType[] = [
  "task",
  "work",
  "approval",
  "event",
  "wait",
  "branch",
  "end",
];

const STEP_LABELS: Record<StepType, [string, string]> = {
  task: ["task", "tasks"],
  work: ["work step", "work steps"],
  approval: ["approval", "approvals"],
  event: ["event", "events"],
  wait: ["wait", "waits"],
  branch: ["branch", "branches"],
  end: ["end", "ends"],
};

/** "3 tasks, 1 approval". */
export const stepSummary = (types: [StepType, number][]) =>
  types
    .map(([type, n]) => `${n} ${STEP_LABELS[type][n === 1 ? 0 : 1]}`)
    .join(", ");

export function workflowRows(
  workflows: WorkflowLike[],
  dataOf: Map<string, WorkflowData>,
  projectNames: Map<string, string>,
  now: Date,
): WorkflowRow[] {
  return workflows
    .map((workflow) => {
      const data = dataOf.get(workflow.id) ?? {
        versions: [],
        recent: [],
        running: [],
      };
      const byId = new Map(data.versions.map((v) => [v.id, v]));
      const published = workflow.publishedVersionId
        ? byId.get(workflow.publishedVersionId)
        : undefined;
      const drafts = data.versions
        .filter((v) => v.status === "draft")
        .map((v) => v.number);
      const counts = new Map<StepType, number>();
      for (const step of Object.values(published?.definition.steps ?? {})) {
        counts.set(step.type, (counts.get(step.type) ?? 0) + 1);
      }
      const last = data.recent[0];
      return {
        id: workflow.id,
        name: workflow.name,
        description: workflow.description,
        project: {
          id: workflow.projectId,
          name: projectNames.get(workflow.projectId) ?? "A project",
        },
        status: workflow.status,
        published: published
          ? {
              number: published.number,
              steps: Object.keys(published.definition.steps).length,
              stepTypes: STEP_ORDER.filter((t) => counts.has(t)).map(
                (t) => [t, counts.get(t)!] as [StepType, number],
              ),
              publishedAt: published.publishedAt,
            }
          : null,
        draft: drafts.length ? Math.max(...drafts) : null,
        running: data.running
          .filter((run) => run.currentStep !== null)
          .map((run) => ({
            id: run.id,
            versionNumber: run.workflowVersionNumber,
            stepKey: run.currentStep!,
            // Known when the run's version was among those loaded.
            stepType:
              byId.get(run.workflowVersionId)?.definition.steps[
                run.currentStep!
              ]?.type ?? null,
            since: run.updatedAt,
          })),
        lastRun: last
          ? {
              id: last.id,
              status: last.status,
              at: last.endedAt ?? last.createdAt,
              failure: last.failure?.message ?? null,
            }
          : null,
        failedLately: data.recent.filter(
          (run) =>
            run.status === "failed" &&
            now.getTime() - Date.parse(run.endedAt ?? run.updatedAt) < 7 * DAY,
        ).length,
        startedByAutomations: data.recent.some(
          (run) => run.automationId !== null,
        ),
        updatedAt: workflow.updatedAt,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.project.name.localeCompare(b.project.name) ||
        a.name.localeCompare(b.name),
    );
}

/** Runs waiting at an approval step, longest waiting first, with their workflow. */
export function approvalsWaiting(rows: WorkflowRow[]) {
  return rows
    .flatMap((row) =>
      row.running
        .filter((run) => run.stepType === "approval")
        .map((run) => ({ workflow: row, run })),
    )
    .sort((a, b) => a.run.since.localeCompare(b.run.since));
}

/** What the workflow's state means, in a few words. */
export function workflowState(row: WorkflowRow): {
  label: string;
  tone: "good" | "warn" | "muted";
} {
  if (row.status === "archived") return { label: "Archived", tone: "muted" };
  if (row.published)
    return { label: `Version ${row.published.number} published`, tone: "good" };
  return { label: "Nothing published", tone: "warn" };
}

export const RUN_STATUS: Record<
  RunStatus,
  { label: string; tone: "good" | "bad" | "info" | "muted" }
> = {
  running: { label: "Running", tone: "info" },
  succeeded: { label: "Succeeded", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

export function workflowAttention(rows: WorkflowRow[], now: Date) {
  const active = rows.filter((row) => row.status === "active");
  const where = (row: WorkflowRow) => `${row.name} (${row.project.name})`;
  return [
    ...approvalsWaiting(rows)
      .filter(({ run }) => now.getTime() - Date.parse(run.since) >= DAY)
      .map(({ workflow, run }) => {
        const days = Math.floor((now.getTime() - Date.parse(run.since)) / DAY);
        return {
          key: `approval:${run.id}`,
          text: `A run of ${where(workflow)} has waited ${days} ${days === 1 ? "day" : "days"} for an approval at "${run.stepKey}".`,
        };
      }),
    ...active
      .filter((row) => row.failedLately > 0)
      .map((row) => ({
        key: `failed:${row.id}`,
        text: `${where(row)}: ${row.failedLately} ${row.failedLately === 1 ? "run" : "runs"} failed in the last week.`,
      })),
    ...active
      .filter((row) => !row.published)
      .map((row) => ({
        key: `unpublished:${row.id}`,
        text: `${where(row)} has nothing published, so automations can't start it${row.draft ? `: version ${row.draft} is a draft` : ""}.`,
      })),
  ];
}

export function workflowTotals(rows: WorkflowRow[]) {
  const active = rows.filter((row) => row.status === "active");
  return {
    workflows: active.length,
    published: active.filter((row) => row.published).length,
    running: rows.reduce((n, row) => n + row.running.length, 0),
    approvals: approvalsWaiting(rows).length,
  };
}
