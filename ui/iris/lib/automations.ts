import type { components } from "./api/generated/kairos-api";
import { taskContextOf } from "./tasks";

type Schemas = components["schemas"];
export type AutomationRequest = Schemas["AutomationRequest"];
export type Automation = Schemas["AutomationResponse"];
export type AutomationRun = Schemas["AutomationRunResponse"];
export type IssueEvent = Schemas["GitHubIssueEventType"];
export type Permission = Schemas["RepositoryPermission"];
export type Condition = Schemas["Condition"];
export type CatalogueEvent = Schemas["AutomationEvent"];
type TaskTrigger = Schemas["TaskOutcomeTrigger"];
export type TaskOutcome = TaskTrigger["outcomes"][number];
export type FailureReason = NonNullable<TaskTrigger["failureReasons"]>[number];

export const EVENTS: { value: IssueEvent; label: string }[] = [
  { value: "github.issue.opened", label: "An issue is opened" },
  { value: "github.issue.labeled", label: "An issue is labelled" },
  {
    value: "github.issue-comment.created",
    label: "Someone comments on an issue",
  },
];

export type ConcurrencyPolicy = "queue" | "cancel-previous" | "skip";

export const CONCURRENCY_POLICIES: {
  value: ConcurrencyPolicy;
  label: string;
}[] = [
  { value: "queue", label: "Wait for the earlier task to finish" },
  { value: "cancel-previous", label: "Cancel the earlier task" },
  { value: "skip", label: "Don't start a new task" },
];

export const PERMISSIONS: { value: Permission; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "maintain", label: "Maintain" },
  { value: "write", label: "Write (default)" },
  { value: "triage", label: "Triage" },
  { value: "read", label: "Read" },
  { value: "any", label: "Anyone, even without access" },
];

/** The fields a task's text can use (Kairos fills them in). */
export const FIELDS = [
  "issue.number",
  "issue.title",
  "issue.url",
  "repository",
  "author",
  "label",
];

/** The automation form's fields, as text. */
export type AutomationFields = Record<string, string>;

/** The fields the task of work assigned to an agent can use in its concurrency key. */
export const WORK_FIELDS = ["workItem.id", "workItem.type", "agent.id"];

/** The fields a schedule's task can use (Kairos's `SCHEDULE_FIELDS`). */
export const SCHEDULE_FIELDS = ["schedule.time", "schedule.date"];

/** The fields a task outcome's task can use (Kairos's `TASK_FIELDS`). */
export const TASK_FIELDS = [
  "task.id",
  "task.topLevelId",
  "task.outcome",
  "task.failureReason",
  "task.budgetScope",
  "task.primaryArtifactId",
  "agent.id",
];

/** What a task of the project ended as, for a task outcome trigger. */
export const OUTCOMES: { value: TaskOutcome; label: string }[] = [
  { value: "failed", label: "Failed" },
  { value: "succeeded", label: "Succeeded" },
  { value: "paused", label: "Paused (a budget ran out)" },
];

/** Why a task failed (Hephaestus's failure reasons), to narrow failures. */
export const FAILURE_REASONS: { value: FailureReason; label: string }[] = [
  { value: "agent_failed", label: "The agent gave up or erred" },
  { value: "verification_failed", label: "Its checks failed" },
  { value: "rejected", label: "Its result was rejected" },
  { value: "timeout", label: "It timed out" },
  { value: "budget_exceeded", label: "A budget ran out" },
  { value: "infrastructure", label: "Something in the platform failed" },
  { value: "subtask_failed", label: "A subtask failed" },
  { value: "access_denied", label: "Access was refused" },
  { value: "policy_denied", label: "A policy refused it" },
];

/** Schedules people often want, offered beside the cron field. */
export const CRON_PRESETS: { value: string; label: string }[] = [
  { value: "0 9 * * 1-5", label: "Weekdays at 9:00" },
  { value: "0 9 * * 1", label: "Mondays at 9:00" },
  { value: "0 * * * *", label: "Every hour" },
  { value: "*/15 * * * *", label: "Every 15 minutes" },
  { value: "0 0 * * *", label: "Every day at midnight" },
  { value: "0 6 1 * *", label: "The first of the month at 6:00" },
];

/** Each trigger's default concurrency key: a new automation's, or one switched to it. */
const DEFAULT_KEYS: Record<FormTrigger, string> = {
  "github.issue": "{{repository}}#{{issue.number}}",
  "ergon.work-assigned": "{{workItem.id}}",
  "hephaestus.task": "{{task.topLevelId}}",
  schedule: "",
  event: "",
};

/**
 * The concurrency key the form shows for a trigger: what was entered for
 * that trigger, else the trigger's default (each trigger has its own
 * fields, so a key isn't carried from one to the other).
 */
export function concurrencyKeyFor(
  trigger: FormTrigger,
  fields: AutomationFields,
): string {
  const entered = fields.trigger ?? "github.issue";
  if (entered === trigger) return fields.concurrencyKey ?? "";
  return DEFAULT_KEYS[trigger];
}

/**
 * The `{{field}}`s a trigger's texts may use: an event's are the
 * catalogue's fields of that event (none known when it isn't listed).
 */
export function fieldsFor(
  trigger: FormTrigger,
  event?: CatalogueEvent,
): string[] {
  switch (trigger) {
    case "ergon.work-assigned":
      return WORK_FIELDS;
    case "schedule":
      return SCHEDULE_FIELDS;
    case "hephaestus.task":
      return TASK_FIELDS;
    case "event":
      return (event?.fields ?? []).map((field) => field.name);
    default:
      return FIELDS;
  }
}

/** The `{{field}}`s a text uses that aren't among `allowed`. */
function unknownFields(text: string, allowed: readonly string[]): string[] {
  return [...text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)]
    .map((match) => match[1])
    .filter((field) => !allowed.includes(field));
}

/** What can fire an automation: every trigger Kairos has. */
export type FormTrigger = Automation["trigger"]["type"];

export const FORM_TRIGGERS: { value: FormTrigger; label: string }[] = [
  { value: "github.issue", label: "Something happens to a GitHub issue" },
  {
    value: "ergon.work-assigned",
    label: "An agent is made responsible for work",
  },
  { value: "schedule", label: "On a schedule" },
  { value: "hephaestus.task", label: "A task of the project ends" },
  { value: "event", label: "Something happens in Aether-os" },
];

const isFormTrigger = (value: string): value is FormTrigger =>
  FORM_TRIGGERS.some((entry) => entry.value === value);

// --- An event trigger's condition ---

/** How a row of the condition editor tests its field. */
export type ConditionTest = "equals" | "not-equals" | "in" | "exists" | "missing";

export const CONDITION_TESTS: { value: ConditionTest; label: string }[] = [
  { value: "equals", label: "is" },
  { value: "not-equals", label: "isn't" },
  { value: "in", label: "is one of" },
  { value: "exists", label: "is set" },
  { value: "missing", label: "isn't set" },
];

export interface ConditionRow {
  field: string;
  test: ConditionTest;
  /** The value, or for `in` the values separated by commas. */
  value: string;
}

export interface ConditionRows {
  /** Every row must hold, or any one. */
  mode: "all" | "any";
  rows: ConditionRow[];
}

const listOf = (text: string) =>
  text
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

/** A row as Kairos's condition (values compared as text). */
function clauseOf(row: ConditionRow): Condition {
  const field = row.field.trim();
  switch (row.test) {
    case "not-equals":
      return { not: { field, equals: row.value.trim() } };
    case "in":
      return { field, in: listOf(row.value) };
    case "exists":
      return { field, exists: true };
    case "missing":
      return { field, exists: false };
    default:
      return { field, equals: row.value.trim() };
  }
}

/** A clause as a row, or null when it's more than the editor writes. */
function rowOf(condition: Condition): ConditionRow | null {
  const keys = Object.keys(condition);
  if (condition.not && keys.length === 1) {
    const inner = condition.not;
    if (
      typeof inner.field === "string" &&
      "equals" in inner &&
      Object.keys(inner).length === 2
    )
      return { field: inner.field, test: "not-equals", value: String(inner.equals ?? "") };
    return null;
  }
  if (typeof condition.field !== "string" || keys.length !== 2) return null;
  if ("equals" in condition)
    return { field: condition.field, test: "equals", value: String(condition.equals ?? "") };
  if (condition.in)
    return { field: condition.field, test: "in", value: condition.in.join(", ") };
  if (typeof condition.exists === "boolean")
    return {
      field: condition.field,
      test: condition.exists ? "exists" : "missing",
      value: "",
    };
  return null;
}

/**
 * A condition as the editor's rows: one clause, or `all` / `any` of
 * clauses. Null when it's deeper than that (the form then shows its JSON).
 */
export function conditionRows(when: Condition | null | undefined): ConditionRows | null {
  if (!when) return { mode: "all", rows: [] };
  const mode = when.all ? "all" : when.any ? "any" : null;
  if (mode && Object.keys(when).length === 1) {
    const rows = (when[mode] ?? []).map(rowOf);
    return rows.every((row): row is ConditionRow => row !== null)
      ? { mode, rows }
      : null;
  }
  const row = rowOf(when);
  return row ? { mode: "all", rows: [row] } : null;
}

/** The editor's rows as a condition: null without rows, one clause for one row. */
export function conditionOf({ mode, rows }: ConditionRows): Condition | null {
  const kept = rows.filter((row) => row.field.trim());
  if (kept.length === 0) return null;
  if (kept.length === 1) return clauseOf(kept[0]);
  return mode === "any"
    ? { any: kept.map(clauseOf) }
    : { all: kept.map(clauseOf) };
}

/** The fields a condition tests, for checking them against the event's. */
function conditionFields(condition: Condition): string[] {
  return [
    ...(condition.field ? [condition.field] : []),
    ...[...(condition.all ?? []), ...(condition.any ?? [])].flatMap(conditionFields),
    ...(condition.not ? conditionFields(condition.not) : []),
  ];
}

/** The condition the form sent (its JSON), or what's wrong with it. */
export function parseCondition(
  text: string,
): { when: Condition | null } | { error: string } {
  if (!text.trim()) return { when: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "The condition isn't valid JSON." };
  }
  if (parsed === null) return { when: null };
  if (typeof parsed !== "object" || Array.isArray(parsed))
    return { error: "The condition is an object, e.g. {\"field\": \"to\", \"equals\": \"done\"}." };
  return { when: parsed as Condition };
}

/** The form's fields for an automation (or a new one's defaults). */
export function fieldsOf(automation?: Automation): AutomationFields {
  if (!automation) {
    return {
      trigger: "github.issue",
      kind: "task",
      event: "github.issue.opened",
      minimumPermission: "write",
      workInRepository: "on",
      concurrencyKey: DEFAULT_KEYS["github.issue"],
      concurrencyPolicy: "queue",
      reviewMaxRounds: "2",
      title: "Fix #{{issue.number}}: {{issue.title}}",
      instructions:
        "Fix the issue {{issue.url}} in {{repository}}, reported by {{author}}.",
    };
  }
  const { action } = automation;
  const trigger =
    automation.trigger.type === "github.issue" ? automation.trigger : null;
  const work =
    automation.trigger.type === "ergon.work-assigned"
      ? automation.trigger
      : null;
  const schedule =
    automation.trigger.type === "schedule" ? automation.trigger : null;
  const outcome =
    automation.trigger.type === "hephaestus.task" ? automation.trigger : null;
  const event = automation.trigger.type === "event" ? automation.trigger : null;
  return {
    trigger: automation.trigger.type,
    workAgentId: work?.agentId ?? "",
    cron: schedule?.cron ?? "",
    timezone: schedule?.timezone ?? "UTC",
    ...Object.fromEntries(
      (outcome?.outcomes ?? []).map((value) => [`outcome:${value}`, "on"]),
    ),
    ...Object.fromEntries(
      (outcome?.failureReasons ?? []).map((value) => [`reason:${value}`, "on"]),
    ),
    taskAgentId: outcome?.agentId ?? "",
    includeSubtasks: outcome?.includeSubtasks ? "on" : "",
    includeAutomationTasks: outcome?.includeAutomationTasks ? "on" : "",
    eventName: event?.event ?? "",
    when: event?.when ? JSON.stringify(event.when) : "",
    includeServiceAccounts: event?.includeServiceAccounts ? "on" : "",
    workflowId: action.workflow?.workflowId ?? "",
    maxActiveTasks: action.maxActiveTasks ? String(action.maxActiveTasks) : "",
    name: automation.name,
    description: automation.description,
    event: trigger?.event ?? "github.issue.opened",
    repositoryLinkId: automation.trigger.repositoryLinkId ?? "",
    label: trigger?.label ?? "",
    minimumPermission: trigger?.minimumPermission ?? "write",
    includePullRequests: trigger?.includePullRequests ? "on" : "",
    includeAetherOs: trigger?.includeAetherOs ? "on" : "",
    kind: action.workflow
      ? "workflow"
      : action.template
        ? "template"
        : action.plan
          ? "plan"
          : "task",
    agentId: action.task?.agentId ?? action.plan?.agentId ?? "",
    title: action.task?.title ?? action.plan?.title ?? "",
    instructions: action.task?.instructions ?? action.plan?.instructions ?? "",
    plan: action.plan ? planText(action.plan) : "",
    templateId: action.template?.templateId ?? "",
    templateVersion: action.template?.version
      ? String(action.template.version)
      : "",
    inputs: Object.entries(action.template?.inputs ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .join("\n"),
    // Its own can't be swapped for another: left out, Kairos keeps it.
    serviceAccountId: automation.ownServiceAccount
      ? ""
      : (action.serviceAccountId ?? ""),
    account: automation.ownServiceAccount ? "own" : "named",
    workInRepository: action.workInRepository === false ? "" : "on",
    review: (action.reviewArtifactKinds ?? []).length > 0 ? "all" : "",
    reviewAgentId: action.reviewAgent?.agentId ?? "",
    reviewMaxRounds: String(action.reviewAgent?.maxRounds ?? 2),
    concurrencyKey: action.concurrency?.key ?? "",
    concurrencyPolicy: action.concurrency?.policy ?? "queue",
    context: (action.context ?? []).map((entry) => entry.itemId).join(","),
  };
}

/** The request for the form's fields, or what's wrong with them. */
export function requestOf(
  fields: AutomationFields,
  catalogue: CatalogueEvent[] = [],
): { request: AutomationRequest } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  if (!value("name")) return { error: "Give the automation a name." };
  const type = value("trigger") || "github.issue";
  if (!isFormTrigger(type)) return { error: "Choose what fires it." };
  const event = catalogue.find((entry) => entry.event === value("eventName"));
  const trigger = triggerOf(type, value, event);
  if ("error" in trigger) return trigger;
  const action = actionOf(type, value, fieldsFor(type, event), Boolean(event) || type !== "event");
  if ("error" in action) return action;
  return {
    request: {
      name: value("name"),
      description: value("description"),
      trigger: trigger.trigger,
      action: action.action,
    },
  };
}

/** The trigger from the form's fields, or what's wrong with them. */
function triggerOf(
  type: FormTrigger,
  value: (name: string) => string,
  event: CatalogueEvent | undefined,
): { trigger: AutomationRequest["trigger"] } | { error: string } {
  const on = (name: string) => value(name) === "on";
  const repositoryLinkId = value("repositoryLinkId") || null;
  switch (type) {
    case "ergon.work-assigned":
      return {
        trigger: {
          type,
          agentId: value("workAgentId") || null,
          repositoryLinkId,
        },
      };
    case "schedule": {
      const cron = value("cron").replace(/\s+/g, " ");
      if (!/^@\w+$/.test(cron) && cron.split(" ").length !== 5) {
        return {
          error:
            "Write the schedule as five fields (minute, hour, day of the month, month, day of the week), e.g. 0 9 * * 1-5.",
        };
      }
      return {
        trigger: {
          type,
          cron,
          timezone: value("timezone") || "UTC",
          repositoryLinkId,
        },
      };
    }
    case "hephaestus.task": {
      const outcomes = OUTCOMES.map((entry) => entry.value).filter((outcome) =>
        on(`outcome:${outcome}`),
      );
      if (outcomes.length === 0)
        return { error: "Choose at least one way a task ends." };
      const reasons = FAILURE_REASONS.map((entry) => entry.value).filter(
        (reason) => on(`reason:${reason}`),
      );
      if (reasons.length && !outcomes.includes("failed")) {
        return {
          error: "Failure reasons narrow failures: check “Failed” too, or clear them.",
        };
      }
      return {
        trigger: {
          type,
          outcomes,
          agentId: value("taskAgentId") || null,
          failureReasons: reasons.length ? reasons : null,
          includeSubtasks: on("includeSubtasks"),
          includeAutomationTasks: on("includeAutomationTasks"),
          repositoryLinkId,
        },
      };
    }
    case "event": {
      if (!value("eventName")) return { error: "Choose the event." };
      const condition = parseCondition(value("when"));
      if ("error" in condition) return condition;
      if (event && condition.when) {
        const known = event.fields.map((field) => field.name);
        const unknown = conditionFields(condition.when).filter(
          (field) => !known.includes(field),
        );
        if (unknown.length) {
          return {
            error: `The condition tests ${unknown[0]}, which ${event.event} doesn't have: use ${known.join(", ")}.`,
          };
        }
      }
      return {
        trigger: {
          type,
          event: value("eventName"),
          when: condition.when,
          includeServiceAccounts: on("includeServiceAccounts"),
          repositoryLinkId,
        },
      };
    }
    default: {
      const issueEvent = value("event") as IssueEvent;
      if (!EVENTS.some((entry) => entry.value === issueEvent))
        return { error: "Choose what fires it." };
      const permission = (value("minimumPermission") || "write") as Permission;
      if (!PERMISSIONS.some((entry) => entry.value === permission))
        return { error: "Choose who may fire it." };
      return {
        trigger: {
          type: "github.issue",
          event: issueEvent,
          repositoryLinkId,
          label: value("label") || null,
          minimumPermission: permission,
          includePullRequests: on("includePullRequests"),
          includeAetherOs: on("includeAetherOs"),
        },
      };
    }
  }
}

/**
 * What it starts, from the form's fields: a task written here, a template's
 * task or a workflow; for work assigned to an agent the work item's task
 * or a workflow. A workflow's tasks take no review or concurrency key
 * (its steps set their own).
 */
function actionOf(
  type: FormTrigger,
  value: (name: string) => string,
  allowed: string[],
  checkFields: boolean,
): { action: AutomationRequest["action"] } | { error: string } {
  const work = type === "ergon.work-assigned";
  const kind = value("kind") || "task";
  const limit = maxActiveTasksOf(value("maxActiveTasks"));
  if ("error" in limit) return limit;
  const context = taskContextOf(value("context").split(","));
  if ("error" in context) return context;
  const common = {
    ...serviceAccountOf(value),
    context: context.context,
    maxActiveTasks: limit.maxActiveTasks,
  };
  if (kind === "workflow") {
    if (!value("workflowId")) return { error: "Choose a workflow." };
    return {
      action: { workflow: { workflowId: value("workflowId") }, ...common },
    };
  }

  let task: AutomationRequest["action"]["task"];
  let template: AutomationRequest["action"]["template"];
  let plan: AutomationRequest["action"]["plan"];
  if (work) {
    // The work item's own task: neither task nor template.
  } else if (kind === "template") {
    if (!value("templateId")) return { error: "Choose a template." };
    const version = value("templateVersion");
    if (version && !/^[1-9][0-9]*$/.test(version))
      return { error: "The template version is a whole number." };
    const inputs: Record<string, string> = {};
    for (const line of value("inputs").split("\n")) {
      if (!line.trim()) continue;
      const at = line.indexOf("=");
      if (at <= 0)
        return { error: `Write each input as name=value ("${line.trim()}").` };
      inputs[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    template = {
      templateId: value("templateId"),
      version: version ? Number(version) : null,
      inputs,
    };
  } else {
    if (!value("agentId")) return { error: "Choose an agent." };
    if (!value("title") || !value("instructions"))
      return { error: "Give the task a title and instructions." };
    task = {
      agentId: value("agentId"),
      title: value("title"),
      instructions: value("instructions"),
    };
    if (kind === "plan") {
      const parsed = planOf(value("plan"));
      if ("error" in parsed) return parsed;
      plan = { ...task, ...parsed.plan };
      task = undefined;
    }
  }
  if (checkFields) {
    const texts = [
      task?.title ?? plan?.title ?? "",
      task?.instructions ?? plan?.instructions ?? "",
      ...planStrings(plan),
      ...Object.values(template?.inputs ?? {}),
      value("concurrencyKey"),
    ];
    const unknown = texts.flatMap((text) => unknownFields(text, allowed));
    if (unknown.length) {
      const usable = allowed.length
        ? `use ${allowed.map((field) => `{{${field}}}`).join(", ")}`
        : "this trigger has none";
      return { error: `{{${unknown[0]}}} isn't one of its fields: ${usable}.` };
    }
  }
  const concurrency = concurrencyOf(value);
  if ("error" in concurrency) return concurrency;
  const review = reviewOf(value);
  if ("error" in review) return review;
  return {
    action: {
      ...(task ? { task } : template ? { template } : plan ? { plan } : {}),
      ...common,
      ...(type === "github.issue" ||
      (type === "event" && value("eventName").startsWith("proxenos.git."))
        ? { workInRepository: value("workInRepository") === "on" }
        : {}),
      ...review.review,
      concurrency: concurrency.concurrency,
    },
  };
}

type PlanAction = NonNullable<AutomationRequest["action"]["plan"]>;
type PlanPart = Pick<
  PlanAction,
  "summary" | "entries" | "milestones" | "outcomeEntryKey"
>;

/** A plan action's plan as the form's JSON. */
function planText(plan: PlanAction): string {
  const { summary, entries, milestones, outcomeEntryKey } = plan;
  return JSON.stringify(
    {
      summary,
      entries,
      ...(milestones?.length ? { milestones } : {}),
      ...(outcomeEntryKey ? { outcomeEntryKey } : {}),
    },
    null,
    2,
  );
}

/**
 * The plan from the form's JSON: a summary and 1 to 20 entries, each with a
 * key, title and description; Kairos and Hephaestus check the rest.
 */
export function planOf(text: string): { plan: PlanPart } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "The plan isn't valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return { error: "The plan is a JSON object with a summary and entries." };
  const { summary, entries, milestones, outcomeEntryKey } = parsed as Record<
    string,
    unknown
  >;
  if (typeof summary !== "string" || !summary.trim())
    return { error: "Give the plan a summary." };
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 20)
    return { error: "A plan has 1 to 20 entries." };
  for (const entry of entries) {
    const { key, title, description } = (entry ?? {}) as Record<
      string,
      unknown
    >;
    if (
      typeof key !== "string" ||
      typeof title !== "string" ||
      typeof description !== "string"
    )
      return { error: "Every entry has a key, a title and a description." };
  }
  if (milestones !== undefined && !Array.isArray(milestones))
    return { error: "The plan's milestones are a list." };
  if (
    outcomeEntryKey !== undefined &&
    outcomeEntryKey !== null &&
    typeof outcomeEntryKey !== "string"
  )
    return { error: "outcomeEntryKey names an entry." };
  return {
    plan: {
      summary,
      entries: entries as PlanPart["entries"],
      ...(milestones ? { milestones: milestones as PlanPart["milestones"] } : {}),
      ...(typeof outcomeEntryKey === "string" ? { outcomeEntryKey } : {}),
    },
  };
}

/** The plan's texts that can use the trigger's fields. */
function planStrings(plan: PlanAction | undefined): string[] {
  if (!plan) return [];
  return [
    plan.summary,
    ...plan.entries.flatMap((entry) =>
      ["title", "description", "expectedOutcome"]
        .map((name) => entry[name])
        .filter((text): text is string => typeof text === "string"),
    ),
  ];
}

/** At most how many of its tasks run at once: empty for no limit, else 1 to 100. */
function maxActiveTasksOf(
  text: string,
): { maxActiveTasks: number | null } | { error: string } {
  if (!text) return { maxActiveTasks: null };
  const limit = Number(text);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return { error: "At most this many tasks at once: a whole number from 1 to 100, or empty." };
  return { maxActiveTasks: limit };
}

/**
 * The service account chosen, or none: Kairos then makes the automation its
 * own when it's created, and keeps the one it has when it's changed.
 */
const serviceAccountOf = (value: (name: string) => string) =>
  value("serviceAccountId")
    ? { serviceAccountId: value("serviceAccountId") }
    : {};

/**
 * Who reviews what its tasks produce: a person (approval), and before them
 * an agent, which needs that approval.
 */
function reviewOf(value: (name: string) => string):
  | {
      review: Pick<
        AutomationRequest["action"],
        "reviewArtifactKinds" | "reviewAgent"
      >;
    }
  | { error: string } {
  const approval = value("review") === "all";
  const agentId = value("reviewAgentId");
  if (agentId && !approval) {
    return {
      error:
        "An agent reviews before a person does: check “Everything it produces needs approval” too.",
    };
  }
  if (
    agentId &&
    value("trigger") !== "ergon.work-assigned" &&
    value("kind") !== "template" &&
    agentId === value("agentId")
  ) {
    return {
      error: "An agent can't review its own work: choose another one.",
    };
  }
  return {
    review: {
      reviewArtifactKinds: approval ? ["*"] : [],
      reviewAgent: agentId
        ? { agentId, maxRounds: Number(value("reviewMaxRounds")) || 2 }
        : null,
    },
  };
}

/** The concurrency setting from the form's fields, or what's wrong with them. */
function concurrencyOf(
  value: (name: string) => string,
):
  | { concurrency: AutomationRequest["action"]["concurrency"] }
  | { error: string } {
  const policy = (value("concurrencyPolicy") || "queue") as ConcurrencyPolicy;
  if (!CONCURRENCY_POLICIES.some((entry) => entry.value === policy)) {
    return { error: "Choose what happens to a second task with the same key." };
  }
  return {
    concurrency: value("concurrencyKey")
      ? { key: value("concurrencyKey"), policy }
      : null,
  };
}

/** What fires an automation, in a sentence. */
export function triggerSummary(
  trigger: Automation["trigger"],
  repositoryName: string | null,
  agentName?: string | null,
): string {
  if (trigger.type === "ergon.work-assigned") {
    const who = trigger.agentId
      ? (agentName ?? "a particular agent")
      : "an agent";
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `When ${who} is made responsible for work in this project, it starts on it${repository}.`;
  }
  if (trigger.type === "schedule") {
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `On the schedule “${trigger.cron}” (${trigger.timezone ?? "UTC"})${repository}.`;
  }
  if (trigger.type === "hephaestus.task") {
    const who = trigger.agentId
      ? (agentName ?? "a particular agent")
      : "an agent";
    const outcomes = trigger.outcomes.join(" or ");
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `When a task of ${who} in this project has ${outcomes}, it starts a task${repository}.`;
  }
  if (trigger.type === "event") {
    const condition = trigger.when ? ", when its condition holds" : "";
    return `On ${trigger.event} in this project${condition}.`;
  }
  const where = repositoryName ?? "any linked repository";
  const what =
    trigger.event === "github.issue.labeled"
      ? `an issue in ${where} is labelled ${trigger.label ? `“${trigger.label}”` : "(any label)"}`
      : trigger.event === "github.issue-comment.created"
        ? `someone comments on an issue in ${where}`
        : `an issue is opened in ${where}`;
  const label =
    trigger.label && trigger.event !== "github.issue.labeled"
      ? ` with the label “${trigger.label}”`
      : "";
  const who =
    trigger.minimumPermission === "any"
      ? "by anyone"
      : `by someone with ${trigger.minimumPermission ?? "write"} access or more`;
  return `When ${what}${label}, ${who}.`;
}

const STATUS: Record<Automation["status"], { label: string; classes: string }> =
  {
    active: {
      label: "Active",
      classes:
        "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    },
    paused: {
      label: "Paused",
      classes:
        "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    },
    archived: {
      label: "Archived",
      classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
    },
  };
export const automationStatus = (status: Automation["status"]) =>
  STATUS[status];

const RUN: Record<AutomationRun["status"], string> = {
  requested: "Requested",
  created: "Task created",
  skipped: "Skipped (one already running)",
  rejected: "Refused",
};
export const runStatusLabel = (status: AutomationRun["status"]) => RUN[status];
