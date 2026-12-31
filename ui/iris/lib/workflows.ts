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
  { type: "parallel", label: "Parallel", hint: "several paths at once" },
  { type: "work", label: "Work", hint: "create, move or assign a work item" },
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
    case "parallel":
      return { type, branches: [], join: "all" };
  }
}

/**
 * A new step under a fresh key, with what it needs: a parallel step gets
 * two new task steps as its branches (each a path of its own).
 */
function withNewStep(
  definition: WorkflowDefinition,
  type: StepType,
  agentId?: string,
): { steps: WorkflowDefinition["steps"]; key: string; step: WorkflowStep } {
  const key = freshStepKey(definition, type);
  const steps = { ...definition.steps };
  let step = newStep(type, agentId);
  if (step.type === "parallel") {
    const branches: string[] = [];
    for (let n = 0; n < 2; n++) {
      const branch = freshStepKey(
        { start: definition.start, steps: { ...steps, [key]: step } },
        "task",
      );
      steps[branch] = newStep("task", agentId);
      branches.push(branch);
    }
    step = { ...step, branches };
  }
  return { steps, key, step };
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
  const { steps, key, step } = withNewStep(definition, type, agentId);
  const next: WorkflowDefinition = {
    start: definition.start || key,
    steps: { ...steps, [key]: step },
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
      exits: exitsOf(step).map(({ label, to }) => ({ label, to })),
      reachable: seen.has(key),
    };
  });
}

/** Where a step goes: the field it's written in, a branch's case by its index. */
export type ExitField =
  | "next"
  | "onFailure"
  | "onRejected"
  | "onTimeout"
  | "otherwise"
  | `case:${number}`
  | `branch:${number}`;

export interface StepExit {
  label: string;
  field: ExitField;
  to: string | null;
}

/** A step's exits: each with its label, the field it's written in and the step it goes to. */
export function stepExits(step: WorkflowStep): StepExit[] {
  const or = (to: string | null | undefined) => to ?? null;
  switch (step.type) {
    case "task":
      return [
        { label: "succeeded", field: "next", to: or(step.next) },
        { label: "failed", field: "onFailure", to: or(step.onFailure) },
      ];
    case "approval":
      return [
        { label: "approved", field: "next", to: or(step.next) },
        { label: "rejected", field: "onRejected", to: or(step.onRejected) },
        ...(step.timeout
          ? [
              {
                label: "timed out",
                field: "onTimeout" as const,
                to: or(step.onTimeout),
              },
            ]
          : []),
      ];
    case "event":
      return [
        { label: "received", field: "next", to: or(step.next) },
        ...(step.timeout
          ? [
              {
                label: "timed out",
                field: "onTimeout" as const,
                to: or(step.onTimeout),
              },
            ]
          : []),
      ];
    case "wait":
      return [{ label: "then", field: "next", to: or(step.next) }];
    case "branch":
      return [
        ...step.cases.map((branchCase, index) => ({
          label: `when ${conditionText(branchCase.when)}`,
          field: `case:${index}` as const,
          to: or(branchCase.next),
        })),
        { label: "otherwise", field: "otherwise", to: or(step.otherwise) },
      ];
    case "work":
      return [
        { label: "done", field: "next", to: or(step.next) },
        { label: "refused", field: "onFailure", to: or(step.onFailure) },
      ];
    case "parallel":
      return [
        {
          label: step.join === "any" ? "one succeeded" : "all succeeded",
          field: "next",
          to: or(step.next),
        },
        { label: "failed", field: "onFailure", to: or(step.onFailure) },
        ...step.branches.map((branch, index) => ({
          label: `branch ${index + 1}`,
          field: `branch:${index}` as const,
          to: branch,
        })),
      ];
    case "end":
      return [];
  }
}

const exitsOf = stepExits;

/**
 * The step with one exit changed: `null` (or "") ends the run there, left
 * out of the step. A branch's case always names a step, so it keeps `""`
 * for Kairos to refuse until one is chosen.
 */
export function withExit(
  step: WorkflowStep,
  field: ExitField,
  to: string | null,
): WorkflowStep {
  if (field.startsWith("branch:")) {
    // A parallel step's branch: another step to start at, or none (removed).
    if (step.type !== "parallel") return step;
    const index = Number(field.slice(7));
    return {
      ...step,
      branches: to
        ? step.branches.map((branch, at) => (at === index ? to : branch))
        : step.branches.filter((_, at) => at !== index),
    };
  }
  if (field.startsWith("case:")) {
    if (step.type !== "branch") return step;
    const index = Number(field.slice(5));
    return {
      ...step,
      cases: step.cases.map((branchCase, at) =>
        at === index ? { ...branchCase, next: to ?? "" } : branchCase,
      ),
    };
  }
  const next = { ...step } as Record<string, unknown>;
  if (to) next[field] = to;
  else delete next[field];
  return next as unknown as WorkflowStep;
}

/** Every exit of every step that goes to `from` sent to `to` instead (or ended, with null). */
function redirect(
  steps: WorkflowDefinition["steps"],
  from: string,
  to: string | null,
): WorkflowDefinition["steps"] {
  return Object.fromEntries(
    Object.entries(steps).map(([key, step]) => [
      key,
      stepExits(step).reduce(
        (changed, exit) =>
          exit.to === from ? withExit(changed, exit.field, to) : changed,
        step,
      ),
    ]),
  );
}

const STEP_KEY = /^[a-z][a-zA-Z0-9_-]{0,63}$/;

/** Renames a step, and every exit that goes to it and the start with it (order kept). */
export function renameStep(
  definition: WorkflowDefinition,
  from: string,
  to: string,
): { definition: WorkflowDefinition } | { error: string } {
  if (from === to) return { definition };
  if (!STEP_KEY.test(to)) {
    return {
      error:
        "A step's name starts with a small letter, then letters, digits, - or _ (at most 64).",
    };
  }
  if (to in definition.steps) return { error: `There's already a step ${to}.` };
  const renamed = Object.fromEntries(
    Object.entries(definition.steps).map(([key, step]) => [
      key === from ? to : key,
      step,
    ]),
  );
  return {
    definition: {
      start: definition.start === from ? to : definition.start,
      steps: redirect(renamed, from, to),
    },
  };
}

/**
 * Removes a step. What went to it goes where it went on success (its
 * first exit), so a chain stays a chain; the start moves on the same way,
 * or to the first step left.
 */
export function removeStep(
  definition: WorkflowDefinition,
  key: string,
): WorkflowDefinition {
  const step = definition.steps[key];
  if (!step) return definition;
  const onward = stepExits(step)[0]?.to ?? null;
  const then = onward === key ? null : onward;
  const rest = Object.fromEntries(
    Object.entries(definition.steps).filter(([other]) => other !== key),
  );
  const steps = redirect(rest, key, then);
  const start =
    definition.start === key
      ? then && then in steps
        ? then
        : (Object.keys(steps)[0] ?? "")
      : definition.start;
  return { start, steps };
}

/**
 * Adds a step of a type under a fresh key. After a step, it takes that
 * step's first exit (`next`, a branch's `otherwise`) and goes on where that
 * went, so it slots into the chain; with no steps yet, it's the start.
 */
export function addStepAfter(
  definition: WorkflowDefinition,
  type: StepType,
  after: string | null,
  agentId?: string,
): { definition: WorkflowDefinition; key: string } {
  const created = withNewStep(definition, type, agentId);
  const { key, steps } = created;
  let step = created.step;
  const before = after ? steps[after] : undefined;
  if (after && before) {
    const exit =
      before.type === "branch"
        ? stepExits(before).find(({ field }) => field === "otherwise")
        : stepExits(before)[0];
    if (exit) {
      const first = stepExits(step)[0];
      if (exit.to && first && type !== "branch") {
        step = withExit(step, first.field, exit.to);
      }
      steps[after] = withExit(before, exit.field, key);
    }
  }
  steps[key] = step;
  return {
    definition: { start: definition.start || key, steps },
    key,
  };
}

/** A step's fields changed, keeping its key and type. */
export function replaceStep(
  definition: WorkflowDefinition,
  key: string,
  step: WorkflowStep,
): WorkflowDefinition {
  return { ...definition, steps: { ...definition.steps, [key]: step } };
}

export type DurationUnit = "M" | "H" | "D";

export const DURATION_UNITS: { unit: DurationUnit; label: string }[] = [
  { unit: "M", label: "minutes" },
  { unit: "H", label: "hours" },
  { unit: "D", label: "days" },
];

/**
 * A duration as an amount and one unit for the form (`PT90M` → 90
 * minutes, `P2D` → 2 days), or null when one unit can't say it
 * (`PT1H30M`, seconds): the form then keeps it as text.
 */
export function durationParts(
  duration: string | null | undefined,
): { amount: number; unit: DurationUnit } | null {
  if (!duration) return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    duration,
  );
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match.map((part) =>
    part === undefined ? 0 : Number(part),
  );
  if (seconds) return null;
  const set = [days, hours, minutes].filter((n) => n > 0).length;
  if (set !== 1) return null;
  if (days) return { amount: days, unit: "D" };
  if (hours) return { amount: hours, unit: "H" };
  return { amount: minutes, unit: "M" };
}

/** An amount of one unit as Kairos's duration (`90`, `M` → `PT90M`), or null for none. */
export function durationOf(amount: number, unit: DurationUnit): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return null;
  return unit === "D" ? `P${amount}D` : `PT${amount}${unit}`;
}

/** The fields a step's texts and conditions can use, from the steps before it: for hints. */
export const RESULT_FIELDS: Record<StepType, string[]> = {
  task: ["outcome", "taskId", "primaryArtifactId", "failureReason"],
  approval: ["outcome", "decidedBy", "comment"],
  wait: ["outcome"],
  event: ["outcome", "eventId", "<the event's fields>"],
  branch: ["outcome"],
  work: ["outcome", "workItemId", "status", "assignmentId", "failureReason"],
  parallel: ["outcome", "branch"],
  end: [],
};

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
      if (step.assign) {
        const { assignee, role } = step.assign;
        return `Makes ${assignee.kind === "agent" ? "an agent" : `a ${assignee.kind}`} ${role ?? "responsible"} for ${step.assign.workItemId ? "a work item" : "the run's work item"}.`;
      }
      return "Acts on work.";
    case "end":
      return `Ends the run, ${step.outcome}${step.message ? `: “${step.message}”` : ""}.`;
    case "parallel":
      return `Runs ${step.branches.length} branches at once (${step.branches.join(", ")}), going on when ${step.join === "any" ? "the first one succeeds" : "every one succeeded"}.`;
  }
}

/**
 * The fields a step's texts and conditions can name, for suggestions: the
 * start by hand's inputs the definition already uses, the other steps'
 * results (an event step's event's fields too), and the run's IDs. The
 * automation's `trigger.*` fields depend on what starts it, so they're left
 * to the hint.
 */
export function fieldSuggestions(
  definition: WorkflowDefinition,
  except: string | null,
  events: { event: string; fields: { name: string }[] }[] = [],
): { name: string; description?: string }[] {
  const inputs = inputNamesOf(definition).map((name) => ({
    name: `trigger.input.${name}`,
    description: "an input of a start by hand",
  }));
  const results = Object.entries(definition.steps).flatMap(([key, step]) => {
    if (key === except) return [];
    const own = RESULT_FIELDS[step.type]
      .filter((field) => !field.startsWith("<"))
      .map((field) => ({
        name: `steps.${key}.${field}`,
        description: `${key}'s result`,
      }));
    const eventFields =
      step.type === "event"
        ? (events
            .find(({ event }) => event === step.event)
            ?.fields.map(({ name }) => ({
              name: `steps.${key}.${name}`,
              description: `the event ${key} received`,
            })) ?? [])
        : [];
    return [...own, ...eventFields];
  });
  return [
    ...inputs,
    ...results,
    { name: "run.id" },
    { name: "workflow.id" },
    { name: "automation.id" },
  ];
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

/**
 * How deep each step run is in parallel steps' branches: 0 on the main
 * path, 1 in a branch, 2 in a branch's parallel step's branch, …
 */
export function stepDepths(steps: WorkflowStepRun[]): Map<string, number> {
  const parents = new Map(steps.map((step) => [step.id, step.parentStepRunId]));
  const depths = new Map<string, number>();
  const depthOf = (id: string, seen = 0): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const parent = parents.get(id) ?? null;
    const depth = parent && seen < 10 ? depthOf(parent, seen + 1) + 1 : 0;
    depths.set(id, depth);
    return depth;
  };
  for (const step of steps) depthOf(step.id);
  return depths;
}

const BRANCH_STATUS: Record<
  NonNullable<WorkflowStepRun["branches"]>[number]["status"],
  string
> = {
  running: "running",
  succeeded: "succeeded",
  failed: "failed",
  cancelled: "cancelled",
};

/** A parallel step's branches in words: "review: succeeded; tests: running". */
export function branchesText(branches: WorkflowStepRun["branches"]): string {
  return (branches ?? [])
    .map(({ key, status }) => `${key}: ${BRANCH_STATUS[status]}`)
    .join("; ");
}
