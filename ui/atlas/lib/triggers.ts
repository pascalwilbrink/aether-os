/**
 * The Triggers page: every active project's Kairos automations, what fires
 * each one and what it starts, as whom, its recent runs and what needs
 * attention. Tested (`triggers.test.ts`).
 */

type Status = "active" | "paused" | "archived";
type RunStatus = "requested" | "created" | "skipped" | "rejected";

export type TriggerKind = "schedule" | "github.issue" | "ergon.work-assigned" | "hephaestus.task" | "event";

interface TriggerLike {
  type: TriggerKind;
  // Each kind's own fields; read by `triggerSummary`.
  [field: string]: unknown;
}

interface ActionLike {
  task?: { agentId: string; title: string };
  template?: { templateId: string; version?: number | null };
  plan?: { agentId: string; title: string; entries: unknown[] };
  workflow?: { workflowId: string };
  serviceAccountId?: string;
  maxActiveTasks?: number | null;
  reviewArtifactKinds?: string[];
}

interface AutomationLike {
  id: string;
  projectId: string;
  name: string;
  description: string;
  status: Status;
  trigger: TriggerLike;
  action: ActionLike;
  nextFireAt: string | null;
  ownServiceAccount: boolean;
  updatedAt: string;
}

interface RunLike {
  id: string;
  status: RunStatus;
  taskId: string | null;
  workflowRunId: string | null;
  rejection: { code: string; message: string } | null;
  createdAt: string;
}

export interface Names {
  projects: Map<string, string>;
  agents: Map<string, string>;
  workflows: Map<string, { name: string; published: boolean }>;
  serviceAccounts: Map<string, string>;
}

export const TRIGGER_KINDS: { value: TriggerKind; label: string; description: string }[] = [
  { value: "schedule", label: "Schedules", description: "Fire at the times a cron expression names." },
  {
    value: "github.issue",
    label: "GitHub issues",
    description: "Fire on issues and comments in repositories linked to the project.",
  },
  {
    value: "ergon.work-assigned",
    label: "Work assigned to an agent",
    description: "Fire when an agent is made responsible for a work item in Ergon.",
  },
  {
    value: "hephaestus.task",
    label: "Task outcomes",
    description: "Fire when a task of the project fails, succeeds or pauses.",
  },
  {
    value: "event",
    label: "Platform events",
    description: "Fire on an event from the catalogue that matches a condition.",
  },
];

const GITHUB_EVENTS: Record<string, string> = {
  "github.issue.opened": "An issue opened",
  "github.issue.labeled": "An issue labelled",
  "github.issue-comment.created": "A comment on an issue",
};

const str = (value: unknown) => (typeof value === "string" ? value : null);

/** What fires it, in a sentence. */
export function triggerSummary(trigger: TriggerLike, names: Names): string {
  switch (trigger.type) {
    case "schedule":
      return `${str(trigger.cron) ?? "?"} (${str(trigger.timezone) ?? "UTC"})`;
    case "github.issue": {
      const label = str(trigger.label);
      const base = GITHUB_EVENTS[str(trigger.event) ?? ""] ?? "A GitHub issue event";
      return label ? `${base}${trigger.event === "github.issue.labeled" ? "" : ", labelled"} "${label}"` : base;
    }
    case "ergon.work-assigned": {
      const agent = str(trigger.agentId);
      return agent ? `Work assigned to ${names.agents.get(agent) ?? "an agent"}` : "Work assigned to any agent";
    }
    case "hephaestus.task": {
      const outcomes = Array.isArray(trigger.outcomes) ? (trigger.outcomes as string[]) : [];
      const agent = str(trigger.agentId);
      return `A task ${outcomes.join(" or ") || "ended"}${agent ? ` (${names.agents.get(agent) ?? "an agent"})` : ""}`;
    }
    case "event": {
      const event = str(trigger.event) ?? "an event";
      return trigger.when ? `${event}, when its condition holds` : event;
    }
  }
}

/** What it starts, in words, with a link target when it's a workflow. */
export function actionSummary(
  action: ActionLike,
  trigger: TriggerLike,
  names: Names,
): { text: string; workflowId: string | null } {
  if (action.workflow) {
    const workflow = names.workflows.get(action.workflow.workflowId);
    return { text: `The workflow ${workflow?.name ?? "(gone)"}`, workflowId: action.workflow.workflowId };
  }
  if (action.task) {
    return { text: `A task for ${names.agents.get(action.task.agentId) ?? "an agent"}: ${action.task.title}`, workflowId: null };
  }
  if (action.plan) {
    const count = action.plan.entries.length;
    return {
      text: `A task for ${names.agents.get(action.plan.agentId) ?? "an agent"} with a plan of ${count} ${count === 1 ? "step" : "steps"}: ${action.plan.title}`,
      workflowId: null,
    };
  }
  if (action.template) {
    const version = action.template.version ? `version ${action.template.version}` : "its latest version";
    return { text: `A task from a template (${version})`, workflowId: null };
  }
  if (trigger.type === "ergon.work-assigned") {
    return { text: "The work item's task, for the assigned agent", workflowId: null };
  }
  return { text: "—", workflowId: null };
}

export interface TriggerRow {
  id: string;
  name: string;
  description: string;
  project: { id: string; name: string };
  status: Status;
  kind: TriggerKind;
  trigger: string;
  action: { text: string; workflowId: string | null };
  /** For a workflow action: whether it has a published version to start. */
  workflowPublished: boolean | null;
  runsAs: { name: string; own: boolean } | null;
  maxActiveTasks: number | null;
  needsReview: boolean;
  nextFireAt: string | null;
  lastRun: { id: string; status: RunStatus; at: string; taskId: string | null; workflowRunId: string | null } | null;
  /** Its runs in the last week (of the newest loaded): started, and refused or skipped. */
  week: { started: number; rejected: number; skipped: number };
  latestRejection: { code: string; message: string; at: string } | null;
  updatedAt: string;
}

const DAY = 24 * 60 * 60 * 1000;

export function triggerRows(
  automations: AutomationLike[],
  runsOf: Map<string, RunLike[]>,
  names: Names,
  now: Date,
): TriggerRow[] {
  return automations
    .map((automation) => {
      const runs = runsOf.get(automation.id) ?? [];
      const week = runs.filter((run) => now.getTime() - Date.parse(run.createdAt) < 7 * DAY);
      const rejected = runs.find((run) => run.status === "rejected" && run.rejection);
      const action = actionSummary(automation.action, automation.trigger, names);
      const accountId = automation.action.serviceAccountId;
      const last = runs[0];
      return {
        id: automation.id,
        name: automation.name,
        description: automation.description,
        project: {
          id: automation.projectId,
          name: names.projects.get(automation.projectId) ?? "A project",
        },
        status: automation.status,
        kind: automation.trigger.type,
        trigger: triggerSummary(automation.trigger, names),
        action,
        workflowPublished: action.workflowId
          ? (names.workflows.get(action.workflowId)?.published ?? false)
          : null,
        runsAs: accountId
          ? {
              name: names.serviceAccounts.get(accountId) ?? "A service account",
              own: automation.ownServiceAccount,
            }
          : null,
        maxActiveTasks: automation.action.maxActiveTasks ?? null,
        needsReview: (automation.action.reviewArtifactKinds ?? []).length > 0,
        nextFireAt: automation.nextFireAt,
        lastRun: last
          ? {
              id: last.id,
              status: last.status,
              at: last.createdAt,
              taskId: last.taskId,
              workflowRunId: last.workflowRunId,
            }
          : null,
        week: {
          started: week.filter((run) => run.status === "created" || run.status === "requested").length,
          rejected: week.filter((run) => run.status === "rejected").length,
          skipped: week.filter((run) => run.status === "skipped").length,
        },
        latestRejection:
          rejected?.rejection
            ? { ...rejected.rejection, at: rejected.createdAt }
            : null,
        updatedAt: automation.updatedAt,
      };
    })
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        a.project.name.localeCompare(b.project.name) ||
        a.name.localeCompare(b.name),
    );
}

const STATUS_ORDER: Record<Status, number> = { active: 0, paused: 1, archived: 2 };

/** The rows by trigger kind, in TRIGGER_KINDS' order, leaving out empty groups. */
export const triggerGroups = (rows: TriggerRow[]) =>
  TRIGGER_KINDS.map((kind) => ({ ...kind, rows: rows.filter((row) => row.kind === kind.value) })).filter(
    (group) => group.rows.length > 0,
  );

export const AUTOMATION_STATUS: Record<Status, { label: string; tone: "good" | "warn" | "muted" }> = {
  active: { label: "Active", tone: "good" },
  paused: { label: "Paused", tone: "warn" },
  archived: { label: "Archived", tone: "muted" },
};

export const RUN_STATUS: Record<RunStatus, { label: string; tone: "good" | "bad" | "info" | "muted" }> = {
  requested: { label: "Sent", tone: "info" },
  created: { label: "Started", tone: "good" },
  skipped: { label: "Skipped", tone: "muted" },
  rejected: { label: "Refused", tone: "bad" },
};

export function triggerAttention(rows: TriggerRow[]) {
  const active = rows.filter((row) => row.status === "active");
  const where = (row: TriggerRow) => `${row.name} (${row.project.name})`;
  return [
    ...active
      .filter((row) => row.week.rejected > 0)
      .map((row) => ({
        key: `rejected:${row.id}`,
        text: `${where(row)}: ${row.week.rejected} ${row.week.rejected === 1 ? "run was" : "runs were"} refused in the last week${row.latestRejection ? ` (${row.latestRejection.message})` : ""}.`,
      })),
    ...active
      .filter((row) => row.workflowPublished === false)
      .map((row) => ({
        key: `workflow:${row.id}`,
        text: `${where(row)} starts a workflow with nothing published, so it can't start it.`,
      })),
    ...active
      .filter((row) => row.runsAs && !row.runsAs.own)
      .map((row) => ({
        key: `shared:${row.id}`,
        text: `${where(row)} runs as ${row.runsAs!.name}, a service account it doesn't own; give it its own so its access can be limited and ended with it.`,
      })),
  ];
}

export function triggerTotals(rows: TriggerRow[]) {
  return {
    active: rows.filter((row) => row.status === "active").length,
    paused: rows.filter((row) => row.status === "paused").length,
    startedThisWeek: rows.reduce((n, row) => n + row.week.started, 0),
    refusedThisWeek: rows.reduce((n, row) => n + row.week.rejected, 0),
  };
}
