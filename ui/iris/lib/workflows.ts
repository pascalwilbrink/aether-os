import type {
  Workflow,
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowRun,
  WorkflowStep,
  WorkflowStepRun,
  WorkflowVersion,
} from "./api/kairos";

/** Kairos's workflow pages (`../../docs/workflows.md`): definitions, versions, runs. */

type Badge = { label: string; classes: string };

const GREEN =
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300";
const AMBER =
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
const BLUE = "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300";
const RED = "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300";
const GREY = "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400";

const WORKFLOW_STATUS: Record<Workflow["status"], Badge> = {
  active: { label: "Active", classes: GREEN },
  archived: { label: "Archived", classes: GREY },
};
export const workflowStatus = (status: Workflow["status"]) =>
  WORKFLOW_STATUS[status];

const VERSION_STATUS: Record<WorkflowVersion["status"], Badge> = {
  draft: { label: "Draft", classes: AMBER },
  published: { label: "Published", classes: GREEN },
  deprecated: { label: "Deprecated", classes: GREY },
};
export const workflowVersionStatus = (status: WorkflowVersion["status"]) =>
  VERSION_STATUS[status];

const RUN_STATUS: Record<WorkflowRun["status"], Badge> = {
  running: { label: "Running", classes: BLUE },
  succeeded: { label: "Succeeded", classes: GREEN },
  failed: { label: "Failed", classes: RED },
  cancelled: { label: "Cancelled", classes: GREY },
};
export const workflowRunStatus = (status: WorkflowRun["status"]) =>
  RUN_STATUS[status];

const STEP_RUN_STATUS: Record<WorkflowStepRun["status"], Badge> = {
  running: { label: "Running", classes: BLUE },
  waiting: { label: "Waiting", classes: AMBER },
  completed: { label: "Done", classes: GREEN },
  cancelled: { label: "Cancelled", classes: GREY },
};
export const stepRunStatus = (status: WorkflowStepRun["status"]) =>
  STEP_RUN_STATUS[status];

export type StepType = WorkflowStep["type"];

export const STEP_TYPES: { type: StepType; label: string; hint: string }[] = [
  { type: "task", label: "Task", hint: "an agent does something" },
  { type: "approval", label: "Approval", hint: "a person approves or rejects" },
  { type: "wait", label: "Wait", hint: "for a while" },
  { type: "event", label: "Event", hint: "until something happens" },
  { type: "branch", label: "Branch", hint: "go one way or another" },
  { type: "work", label: "Work", hint: "create or move a work item" },
  { type: "end", label: "End", hint: "succeeded or failed" },
];

/** A first definition: an approval, then the end either way. */
export const STARTER_DEFINITION: WorkflowDefinition = {
  start: "approve",
  steps: {
    approve: {
      type: "approval",
      title: "Go ahead with {{trigger.input.topic}}?",
      instructions: "Approve to finish the run, reject to fail it.",
      timeout: "P2D",
      next: "done",
      onRejected: "stop",
    },
    done: { type: "end", outcome: "succeeded", message: "Approved" },
    stop: { type: "end", outcome: "failed", message: "Not approved" },
  },
};

/** A new step of each type, as the editor adds it (its fields to fill in). */
export function newStep(type: StepType, agentId?: string): WorkflowStep {
  switch (type) {
    case "task":
      return {
        type,
        task: {
          ...(agentId ? { agentId } : {}),
          title: "What the agent does",
          instructions:
            "How, using {{trigger.input.topic}} or a step's results.",
        },
        workInRepository: false,
      };
    case "approval":
      return { type, title: "Go ahead?", timeout: "P2D" };
    case "wait":
      return { type, duration: "PT1H" };
    case "event":
      return {
        type,
        event: "ergon.work-item.status-changed",
        when: { field: "to", equals: "done" },
        timeout: "P7D",
      };
    case "branch":
      return {
        type,
        cases: [
          {
            when: { field: "trigger.input.topic", exists: true },
            next: "",
          },
        ],
      };
    case "work":
      return {
        type,
        create: { type: "task", title: "Follow up on {{trigger.input.topic}}" },
      };
    case "end":
      return { type, outcome: "succeeded", message: "Done" };
  }
}

/** A key not used yet: the type, then `-2`, `-3`, … */
export function freshStepKey(
  definition: WorkflowDefinition,
  type: StepType,
): string {
  if (!(type in definition.steps)) return type;
  for (let n = 2; ; n++) {
    if (!(`${type}-${n}` in definition.steps)) return `${type}-${n}`;
  }
}

/**
 * The editor's "Add a step": the step appended to the definition in the
 * text, as formatted JSON. A definition with no steps starts at it.
 */
export function addStepToText(
  text: string,
  type: StepType,
  agentId?: string,
): { text: string; key: string } | { error: string } {
  const parsed = definitionFromText(text);
  if ("error" in parsed) return parsed;
  const definition = parsed.definition;
  const key = freshStepKey(definition, type);
  const next: WorkflowDefinition = {
    start: definition.start || key,
    steps: { ...definition.steps, [key]: newStep(type, agentId) },
  };
  return { text: definitionText(next), key };
}

export const definitionText = (definition: WorkflowDefinition) =>
  JSON.stringify(definition, null, 2);

const TYPES = new Set<string>(STEP_TYPES.map(({ type }) => type));

/**
 * The definition in the editor, checked for its shape: an object with a
 * `start` and `steps`, each step an object of a known type. Kairos checks
 * the rest when the version is saved (targets, fields, reachability).
 */
export function definitionFromText(
  text: string,
): { definition: WorkflowDefinition } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return {
      error: `The definition isn't valid JSON: ${(error as Error).message}`,
    };
  }
  if (!isObject(value)) {
    return { error: "The definition must be a JSON object." };
  }
  if (typeof value.start !== "string") {
    return { error: "The definition needs `start`: the first step's key." };
  }
  if (!isObject(value.steps)) {
    return { error: "The definition needs `steps`: an object of steps." };
  }
  for (const [key, step] of Object.entries(value.steps)) {
    if (!isObject(step) || typeof step.type !== "string") {
      return { error: `The step ${key} needs a \`type\`.` };
    }
    if (!TYPES.has(step.type)) {
      return {
        error: `The step ${key} has an unknown type, ${step.type}: one of ${[...TYPES].join(", ")}.`,
      };
    }
  }
  return { definition: value as unknown as WorkflowDefinition };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Kairos's problems with a definition (`400`, a JSON Pointer each, under
 * `/definition`) as lines naming the step: "steps › review › next: …".
 */
export function definitionProblemLines(
  errors: {
    pointer: string | null;
    parameter: string | null;
    detail: string;
  }[],
): string[] {
  return errors.map(({ pointer, parameter, detail }) => {
    const where = (pointer ?? parameter ?? "")
      .replace(/^\/definition/, "")
      .split("/")
      .filter(Boolean)
      .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
      .join(" › ");
    return where ? `${where}: ${detail}` : detail;
  });
}

const UNITS: [string, string][] = [
  ["D", "day"],
  ["H", "hour"],
  ["M", "minute"],
  ["S", "second"],
];

/** `PT2H30M` → "2 hours 30 minutes"; anything else as it is. */
export function durationText(duration: string): string {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    duration,
  );
  if (!match || duration === "P" || duration.endsWith("T")) return duration;
  const parts = UNITS.flatMap(([, unit], index) => {
    const amount = match[index + 1];
    if (!amount) return [];
    const n = Number(amount);
    return [`${n} ${unit}${n === 1 ? "" : "s"}`];
  });
  return parts.length ? parts.join(" ") : duration;
}

/** A condition in words: `steps.triage.outcome is succeeded`, `all of (…)`. */
export function conditionText(condition: WorkflowCondition): string {
  if (condition.all) {
    return `all of (${condition.all.map(conditionText).join("; ")})`;
  }
  if (condition.any) {
    return `any of (${condition.any.map(conditionText).join("; ")})`;
  }
  if (condition.not) return `not (${conditionText(condition.not)})`;
  const field = condition.field ?? "?";
  if (condition.in) {
    return `${field} is one of ${condition.in.map(String).join(", ")}`;
  }
  if (condition.exists !== undefined) {
    return condition.exists ? `${field} is set` : `${field} isn't set`;
  }
  if ("equals" in condition) return `${field} is ${String(condition.equals)}`;
  return field;
}

export interface StepOutline {
  key: string;
  type: StepType;
  /** What it does, in a sentence. */
  summary: string;
  /** Where it goes: a label ("approved", "otherwise") and a step, or null for the run's end. */
  exits: { label: string; to: string | null }[];
  /** Whether it can be reached from the start (Kairos refuses a version where it can't). */
  reachable: boolean;
}

/**
 * The steps in the order they're reached from the start (breadth first),
 * then any that can't be, each with what it does and where it goes.
 */
export function stepOutline(definition: WorkflowDefinition): StepOutline[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const queue = [definition.start];
  while (queue.length > 0) {
    const key = queue.shift()!;
    const step = definition.steps[key];
    if (seen.has(key) || !step) continue;
    seen.add(key);
    order.push(key);
    for (const exit of exitsOf(step)) {
      if (exit.to) queue.push(exit.to);
    }
  }
  const unreachable = Object.keys(definition.steps).filter(
    (key) => !seen.has(key),
  );
  return [...order, ...unreachable].map((key) => {
    const step = definition.steps[key];
    return {
      key,
      type: step.type,
      summary: stepSummary(step),
      exits: exitsOf(step),
      reachable: seen.has(key),
    };
  });
}

function exitsOf(step: WorkflowStep): { label: string; to: string | null }[] {
  const or = (to: string | null | undefined) => to ?? null;
  switch (step.type) {
    case "task":
      return [
        { label: "succeeded", to: or(step.next) },
        { label: "failed", to: or(step.onFailure) },
      ];
    case "approval":
      return [
        { label: "approved", to: or(step.next) },
        { label: "rejected", to: or(step.onRejected) },
        ...(step.timeout
          ? [{ label: "timed out", to: or(step.onTimeout) }]
          : []),
      ];
    case "event":
      return [
        { label: "received", to: or(step.next) },
        ...(step.timeout
          ? [{ label: "timed out", to: or(step.onTimeout) }]
          : []),
      ];
    case "wait":
      return [{ label: "then", to: or(step.next) }];
    case "branch":
      return [
        ...step.cases.map((branchCase) => ({
          label: `when ${conditionText(branchCase.when)}`,
          to: or(branchCase.next),
        })),
        { label: "otherwise", to: or(step.otherwise) },
      ];
    case "work":
      return [
        { label: "done", to: or(step.next) },
        { label: "refused", to: or(step.onFailure) },
      ];
    case "end":
      return [];
  }
}

/** What a step does, in a sentence. */
export function stepSummary(step: WorkflowStep): string {
  switch (step.type) {
    case "task":
      if (step.template) {
        return `Starts a task from a template${step.template.version ? ` (version ${step.template.version})` : " (its latest version)"}.`;
      }
      return `Starts a task: “${step.task?.title ?? ""}”${step.task?.agentId ? "" : ", by the agent the work was assigned to"}.`;
    case "approval":
      return `Asks for approval: “${step.title}”${step.timeout ? `, for at most ${durationText(step.timeout)}` : ""}.`;
    case "wait":
      return `Waits ${durationText(step.duration)}.`;
    case "event":
      return `Waits for ${step.event}${step.when ? ` where ${conditionText(step.when)}` : ""}${step.timeout ? `, for at most ${durationText(step.timeout)}` : ""}.`;
    case "branch":
      return `Goes the way of the first case that holds (${step.cases.length} ${step.cases.length === 1 ? "case" : "cases"}).`;
    case "work":
      if (step.create) {
        return `Creates a ${step.create.type} work item: “${step.create.title}”.`;
      }
      if (step.transition) {
        return `Moves ${step.transition.workItemId ? "a work item" : "the run's work item"}: ${step.transition.action.replace("_", " ")}.`;
      }
      return "Acts on work.";
    case "end":
      return `Ends the run, ${step.outcome}${step.message ? `: “${step.message}”` : ""}.`;
  }
}

/** The `trigger.input.<name>` fields a definition uses: what a start by hand asks for. */
export function inputNamesOf(definition: WorkflowDefinition): string[] {
  const names = new Set<string>();
  for (const match of JSON.stringify(definition).matchAll(
    /trigger\.input\.([A-Za-z][A-Za-z0-9_]*)/g,
  )) {
    names.add(match[1]);
  }
  return [...names].sort();
}

const INPUT_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/** A start by hand's inputs from `name=value` lines (blank lines skipped; at most 20). */
export function inputsFromText(
  text: string,
): { inputs: Record<string, string> } | { error: string } {
  const inputs: Record<string, string> = {};
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const at = line.indexOf("=");
    const name = (at < 0 ? line : line.slice(0, at)).trim();
    if (at < 0 || !INPUT_NAME.test(name)) {
      return {
        error: `“${line.trim()}” isn't an input: write name=value, the name a letter then letters, digits or _.`,
      };
    }
    inputs[name] = line.slice(at + 1).trim();
  }
  if (Object.keys(inputs).length > 20) {
    return { error: "A run takes at most 20 inputs." };
  }
  return { inputs };
}

/** The inputs form's starting text: one `name=` line per input the published version uses. */
export const inputsTemplate = (names: string[]) =>
  names.map((name) => `${name}=`).join("\n");

/** Who or what started a run. */
export function startedByText(
  run: Pick<WorkflowRun, "automationId" | "startedBy" | "workItemId">,
  names: { automation?: string | null; person?: string | null } = {},
): string {
  if (run.automationId) {
    return `the automation ${names.automation ?? run.automationId}${run.workItemId ? ", for work assigned to an agent" : ""}`;
  }
  return run.startedBy ? (names.person ?? "a person, by hand") : "by hand";
}

const FAILURES: Record<string, string> = {
  STEP_FAILED: "a step failed and had nowhere to go",
  APPROVAL_REJECTED: "an approval was rejected",
  APPROVAL_TIMED_OUT: "an approval wasn't decided in time",
  EVENT_TIMED_OUT: "the event it waited for didn't come in time",
  END: "it reached an end step that fails",
  STEP_LIMIT_REACHED: "it ran too many steps (200)",
};

/** Why a run failed, in words, with Kairos's message. */
export function runFailureText(failure: WorkflowRun["failure"]): string | null {
  if (!failure) return null;
  const why = FAILURES[failure.code] ?? failure.code;
  const at = failure.stepKey ? ` at ${failure.stepKey}` : "";
  return `Failed${at}: ${why}${failure.message ? `. ${failure.message}` : "."}`;
}

/** A step run's result as `name: value` pairs, `outcome` first. */
export function resultEntries(
  result: WorkflowStepRun["result"],
): [string, string][] {
  if (!result) return [];
  return Object.entries(result)
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .sort(([a], [b]) =>
      a === "outcome" ? -1 : b === "outcome" ? 1 : a.localeCompare(b),
    );
}

/** The approvals a run is waiting at, which people with `task:approve` decide. */
export const waitingApprovals = (steps: WorkflowStepRun[]) =>
  steps.filter((step) => step.type === "approval" && step.status === "waiting");

/** The version the editor starts from: a draft is changed in place, else the next starts from the latest. */
export function editorStart(versions: WorkflowVersion[]): {
  draft: WorkflowVersion | null;
  definition: WorkflowDefinition;
} {
  const latest = [...versions].sort((a, b) => b.number - a.number)[0];
  if (!latest) return { draft: null, definition: STARTER_DEFINITION };
  return {
    draft: latest.status === "draft" ? latest : null,
    definition: latest.definition,
  };
}
