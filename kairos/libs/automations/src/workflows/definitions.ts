import type { ApiTypes } from '@kairos/core';

import {
  CATALOGUE_FIELDS,
  catalogueEntry,
  fieldNamesOf,
} from '../events/catalogue.js';
import { SCHEDULE_FIELDS } from '../schedules.js';
import {
  FIELDS,
  TASK_FIELDS,
  UNTRUSTED_FIELDS,
  WORK_FIELDS,
} from '../triggers.js';

export type WorkflowStep = ApiTypes.WorkflowStep;
/**
 * A definition as Kairos keeps it: the API's, with every named step there
 * (the generated type has them optional, as any map's values).
 */
export interface WorkflowDefinition {
  start: string;
  steps: Record<string, WorkflowStep>;
}
export type Condition = ApiTypes.Condition;
export type StepType = WorkflowStep['type'];

/** What a step came to: its `outcome` and its type's fields (docs/workflows.md). */
export type StepResult = { outcome: string } & Record<string, string | null>;

/** The values texts and conditions read: `trigger.*`, `steps.*.*`, `run.id`, … */
export type Scope = Record<string, string | null>;

type Problem = { pointer: string; detail: string };

/** At most this many step runs in one run (docs/workflows.md, Proposal). */
export const MAX_STEP_RUNS = 200;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A wait's, an approval's and an event step's timeout's bounds. */
const MIN_DURATION = MINUTE;
const MAX_DURATION = 30 * DAY;
const MAX_CONDITION_DEPTH = 5;
/** Parallel steps inside parallel steps' branches, at most this deep. */
export const MAX_PARALLEL_DEPTH = 3;

/** The results each type of step has, for `steps.<key>.<result>`. */
export const STEP_RESULTS: Record<StepType, readonly string[]> = {
  task: ['outcome', 'taskId', 'failureReason', 'primaryArtifactId'],
  approval: ['outcome', 'decidedBy', 'comment'],
  wait: ['outcome'],
  event: ['outcome', 'eventId'],
  branch: ['outcome'],
  end: ['outcome'],
  work: ['outcome', 'workItemId', 'status', 'assignmentId', 'failureReason'],
  parallel: ['outcome', 'branch'],
};

/**
 * The trigger fields a workflow can name (`trigger.<field>`): any trigger's
 * that can start one, since a workflow doesn't know which automations do.
 */
export const TRIGGER_FIELDS: readonly string[] = [
  ...new Set<string>([
    ...FIELDS,
    ...SCHEDULE_FIELDS,
    ...TASK_FIELDS,
    ...WORK_FIELDS,
    'workItem.title',
    ...CATALOGUE_FIELDS,
  ]),
];

/** A start by hand's inputs: `trigger.input.<name>`. */
const INPUT_FIELD = /^input\.[A-Za-z][A-Za-z0-9_]{0,63}$/;

const RUN_FIELDS = ['run.id', 'workflow.id', 'automation.id'] as const;

/** `{{name}}` in a workflow's texts; step keys can have digits, `_` and `-`. */
const PLACEHOLDER = /{{\s*([A-Za-z0-9_.-]+)\s*}}/g;

/** ISO 8601 in days, hours, minutes and seconds, in milliseconds; null if not one. */
export function durationMs(text: string): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    text,
  );
  if (!match || text === 'P' || text.endsWith('T')) return null;
  const [, days, hours, minutes, seconds] = match.map((part) =>
    part === undefined ? 0 : Number(part),
  );
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]);
}

/**
 * The results a step has: its type's, and for an event step the event's
 * fields too (`steps.<key>.workItem.id`).
 */
export function resultsOf(step: WorkflowStep): readonly string[] {
  if (step.type !== 'event') return STEP_RESULTS[step.type];
  const entry = catalogueEntry(step.event);
  return entry
    ? [...STEP_RESULTS.event, ...fieldNamesOf(entry)]
    : STEP_RESULTS.event;
}

/** Whether `name` is a field a definition's texts and conditions may use. */
function knownField(name: string, steps: WorkflowDefinition['steps']): boolean {
  if ((RUN_FIELDS as readonly string[]).includes(name)) return true;
  if (name.startsWith('trigger.')) {
    const field = name.slice('trigger.'.length);
    return TRIGGER_FIELDS.includes(field) || INPUT_FIELD.test(field);
  }
  const match = /^steps\.([^.]+)\.(.+)$/.exec(name);
  if (!match) return false;
  const step = steps[match[1]];
  return step !== undefined && resultsOf(step).includes(match[2]);
}

function fieldProblem(name: string): string {
  return `Unknown field ${name}: use trigger.<field> (${TRIGGER_FIELDS.join(', ')}, or input.<name> for a start by hand), steps.<key>.<result> of a step of this workflow, run.id, workflow.id or automation.id.`;
}

/** The steps a step can go on to, with where each is named. */
function targetsOf(step: WorkflowStep): { pointer: string; key: string }[] {
  const named: [string, string | null | undefined][] = [];
  switch (step.type) {
    case 'task':
      named.push(['next', step.next], ['onFailure', step.onFailure]);
      break;
    case 'wait':
      named.push(['next', step.next]);
      break;
    case 'event':
      named.push(['next', step.next], ['onTimeout', step.onTimeout]);
      break;
    case 'approval':
      named.push(
        ['next', step.next],
        ['onRejected', step.onRejected],
        ['onTimeout', step.onTimeout],
      );
      break;
    case 'branch':
      step.cases.forEach((entry, index) =>
        named.push([`cases/${index}/next`, entry.next]),
      );
      named.push(['otherwise', step.otherwise]);
      break;
    case 'work':
    case 'parallel':
      named.push(['next', step.next], ['onFailure', step.onFailure]);
      break;
    case 'end':
      break;
  }
  return named
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([pointer, key]) => ({ pointer, key }));
}

/** A step's texts that may hold `{{…}}`, with where each is. */
function textsOf(step: WorkflowStep): { pointer: string; text: string }[] {
  if (step.type === 'task') {
    return [
      ...(step.task
        ? [
            { pointer: 'task/title', text: step.task.title },
            { pointer: 'task/instructions', text: step.task.instructions },
          ]
        : []),
      ...Object.entries(step.template?.inputs ?? {}).map(([name, text]) => ({
        pointer: `template/inputs/${name}`,
        text,
      })),
    ];
  }
  if (step.type === 'work') {
    return workTextsOf(step);
  }
  if (step.type === 'approval') {
    return [
      { pointer: 'title', text: step.title },
      ...(step.instructions
        ? [{ pointer: 'instructions', text: step.instructions }]
        : []),
    ];
  }
  return [];
}

/** A work step's texts: what it creates, or which work it moves and why. */
function workTextsOf(
  step: Extract<WorkflowStep, { type: 'work' }>,
): { pointer: string; text: string }[] {
  const texts: { pointer: string; text: string | undefined }[] = [];
  if (step.create) {
    const { create } = step;
    texts.push(
      { pointer: 'create/title', text: create.title },
      { pointer: 'create/description', text: create.description },
      { pointer: 'create/expectedOutcome', text: create.expectedOutcome },
      { pointer: 'create/parentId', text: create.parentId },
      ...(create.acceptanceCriteria ?? []).map((text, index) => ({
        pointer: `create/acceptanceCriteria/${index}`,
        text,
      })),
    );
  }
  if (step.transition) {
    texts.push(
      { pointer: 'transition/workItemId', text: step.transition.workItemId },
      { pointer: 'transition/reason', text: step.transition.reason },
    );
  }
  if (step.assign) {
    texts.push(
      { pointer: 'assign/workItemId', text: step.assign.workItemId },
      { pointer: 'assign/assignee/id', text: step.assign.assignee.id },
      {
        pointer: 'assign/assignee/versionId',
        text: step.assign.assignee.versionId,
      },
      { pointer: 'assign/reason', text: step.assign.reason },
    );
  }
  return texts.filter(
    (entry): entry is { pointer: string; text: string } =>
      typeof entry.text === 'string',
  );
}

/**
 * Problems with a condition, as JSON Pointers under `pointer`: its shape,
 * its depth, and fields `fieldIssue` doesn't know (it returns the problem's
 * detail, or null for a known field). Also checks event triggers' `when`.
 */
export function conditionProblems(
  condition: Condition,
  pointer: string,
  fieldIssue: (name: string) => string | null,
  depth = 1,
): Problem[] {
  if (depth > MAX_CONDITION_DEPTH) {
    return [
      {
        pointer,
        detail: `Conditions are at most ${MAX_CONDITION_DEPTH} deep.`,
      },
    ];
  }
  const combinators = (['all', 'any', 'not'] as const).filter(
    (name) => condition[name] !== undefined,
  );
  const tests = (['equals', 'in', 'exists'] as const).filter(
    (name) => condition[name] !== undefined,
  );
  const hasField = condition.field !== undefined;
  if (combinators.length + (hasField ? 1 : 0) !== 1) {
    return [
      {
        pointer,
        detail: 'Give exactly one of all, any, not and field.',
      },
    ];
  }
  if (hasField) {
    const problems: Problem[] = [];
    if (tests.length !== 1) {
      problems.push({
        pointer,
        detail: 'A field takes exactly one of equals, in and exists.',
      });
    }
    const issue = fieldIssue(condition.field!);
    if (issue) problems.push({ pointer: `${pointer}/field`, detail: issue });
    return problems;
  }
  if (tests.length > 0) {
    return [
      {
        pointer,
        detail: `${tests.join(', ')} go with a field, not with ${combinators[0]}.`,
      },
    ];
  }
  if (condition.not) {
    return conditionProblems(
      condition.not,
      `${pointer}/not`,
      fieldIssue,
      depth + 1,
    );
  }
  const name = combinators[0] as 'all' | 'any';
  return (condition[name] ?? []).flatMap((inner, index) =>
    conditionProblems(
      inner,
      `${pointer}/${name}/${index}`,
      fieldIssue,
      depth + 1,
    ),
  );
}

/**
 * Problems with a definition, as JSON Pointers under `/definition`
 * (docs/workflows.md, Checked when a version is saved): steps that are
 * named but missing or never reached, unknown fields, a task step without
 * exactly one of `task` and `template`, durations out of bounds, malformed
 * conditions, and loops through branches alone.
 */
export function definitionProblems(definition: WorkflowDefinition): Problem[] {
  const { steps } = definition;
  const problems: Problem[] = [];
  if (!(definition.start in steps)) {
    problems.push({
      pointer: '/definition/start',
      detail: `There's no step ${definition.start}.`,
    });
  }
  for (const [key, step] of Object.entries(steps)) {
    const at = `/definition/steps/${key}`;
    if (step.type === 'task' && !step.task === !step.template) {
      problems.push({
        pointer: at,
        detail: 'Give exactly one of task and template.',
      });
    }
    if (step.type === 'work') {
      problems.push(...workStepProblems(step, at));
    }
    if (step.type === 'wait') {
      const ms = durationMs(step.duration);
      if (ms === null || ms < MIN_DURATION || ms > MAX_DURATION) {
        problems.push({
          pointer: `${at}/duration`,
          detail: 'Wait between 1 minute and 30 days, e.g. PT1H or P2D.',
        });
      }
    }
    if (step.type === 'approval' && step.timeout) {
      const ms = durationMs(step.timeout);
      if (ms === null || ms < MIN_DURATION || ms > MAX_DURATION) {
        problems.push({
          pointer: `${at}/timeout`,
          detail: 'A timeout is between 1 minute and 30 days, e.g. P2D.',
        });
      }
    }
    if (step.type === 'event') {
      problems.push(...eventStepProblems(step, at, steps));
    }
    if (step.type === 'parallel') {
      step.branches.forEach((branch, index) => {
        if (!(branch in steps)) {
          problems.push({
            pointer: `${at}/branches/${index}`,
            detail: `There's no step ${branch}.`,
          });
        } else if (branch === key) {
          problems.push({
            pointer: `${at}/branches/${index}`,
            detail: `${key} can't be one of its own branches.`,
          });
        }
      });
      if (new Set(step.branches).size !== step.branches.length) {
        problems.push({
          pointer: `${at}/branches`,
          detail: 'Each branch is named once.',
        });
      }
    }
    if (step.type === 'branch') {
      step.cases.forEach((entry, index) =>
        problems.push(
          ...conditionProblems(
            entry.when,
            `${at}/cases/${index}/when`,
            (name) => (knownField(name, steps) ? null : fieldProblem(name)),
          ),
        ),
      );
    }
    for (const { pointer, text } of textsOf(step)) {
      const unknown = placeholdersIn(text).filter(
        (name) => !knownField(name, steps),
      );
      if (unknown.length > 0) {
        problems.push({
          pointer: `${at}/${pointer}`,
          detail: unknown.map(fieldProblem).join(' '),
        });
      }
    }
    for (const target of targetsOf(step)) {
      if (!(target.key in steps)) {
        problems.push({
          pointer: `${at}/${target.pointer}`,
          detail: `There's no step ${target.key}.`,
        });
      }
    }
  }
  if (problems.length > 0) return problems;

  const reached = new Set<string>();
  const queue = [definition.start];
  while (queue.length > 0) {
    const key = queue.pop()!;
    if (reached.has(key)) continue;
    reached.add(key);
    queue.push(
      ...targetsOf(steps[key]).map((target) => target.key),
      ...branchesOf(steps[key]),
    );
  }
  for (const key of Object.keys(steps)) {
    if (!reached.has(key)) {
      problems.push({
        pointer: `/definition/steps/${key}`,
        detail: `No step leads to ${key} from ${definition.start}.`,
      });
    }
  }
  if (problems.length > 0) return problems;
  problems.push(...laneProblems(definition));
  const loop = branchLoop(steps);
  if (loop) {
    problems.push({
      pointer: `/definition/steps/${loop[0]}`,
      detail: `${loop.join(' → ')} loops through branches alone: put a task, wait, event, approval or work step in the loop.`,
    });
  }
  return problems;
}

/** A parallel step's branches (the steps each starts at); none for other steps. */
export function branchesOf(step: WorkflowStep): readonly string[] {
  return step.type === 'parallel' ? step.branches : [];
}

/**
 * The paths a definition's steps are on, each step on exactly one: the
 * main path from `start`, and each parallel step's branches from the step
 * a branch starts at. A step reached from two paths is a problem (a
 * branch's steps are its own, docs/workflows.md, Running steps in
 * parallel), as are parallel steps more than `MAX_PARALLEL_DEPTH` deep.
 */
function laneProblems(definition: WorkflowDefinition): Problem[] {
  const { steps } = definition;
  const problems: Problem[] = [];
  const laneOf = new Map<string, string>();
  const describe = (lane: string) => {
    if (lane === '') return "the workflow's main path";
    const [parallel, branch] = lane.split('\u0000').slice(-2);
    return `${parallel}'s branch ${branch}`;
  };
  const visit = (start: string, lane: string, depth: number) => {
    const queue = [start];
    while (queue.length > 0) {
      const key = queue.pop()!;
      const known = laneOf.get(key);
      if (known === lane) continue;
      if (known !== undefined) {
        problems.push({
          pointer: `/definition/steps/${key}`,
          detail: `${key} is on ${describe(known)} and on ${describe(lane)}: a branch's steps are its own.`,
        });
        continue;
      }
      laneOf.set(key, lane);
      const step = steps[key];
      queue.push(...targetsOf(step).map((target) => target.key));
      if (step.type !== 'parallel') continue;
      if (depth + 1 > MAX_PARALLEL_DEPTH) {
        problems.push({
          pointer: `/definition/steps/${key}`,
          detail: `Parallel steps are at most ${MAX_PARALLEL_DEPTH} deep.`,
        });
        continue;
      }
      for (const branch of step.branches) {
        visit(branch, `${lane}\u0000${key}\u0000${branch}`, depth + 1);
      }
    }
  };
  visit(definition.start, '', 0);
  return problems;
}

/**
 * A work step's problems: not exactly one of `create`, `transition` and
 * `assign`, an agent's version on anyone else, and
 * untrusted fields (an issue's title) in its texts, which would become
 * work's content as if a person wrote it (docs/git.md, Untrusted input).
 */
function workStepProblems(
  step: Extract<WorkflowStep, { type: 'work' }>,
  at: string,
): Problem[] {
  const problems: Problem[] = [];
  if (
    [step.create, step.transition, step.assign].filter(Boolean).length !== 1
  ) {
    problems.push({
      pointer: at,
      detail: 'Give exactly one of create, transition and assign.',
    });
  }
  if (
    step.assign?.assignee.versionId &&
    step.assign.assignee.kind !== 'agent'
  ) {
    problems.push({
      pointer: `${at}/assign/assignee/versionId`,
      detail: 'Only an agent has a version.',
    });
  }
  for (const { pointer, text } of workTextsOf(step)) {
    const untrusted = placeholdersIn(text).filter(
      (name) =>
        name.startsWith('trigger.') &&
        UNTRUSTED_FIELDS.has(name.slice('trigger.'.length)),
    );
    if (untrusted.length > 0) {
      problems.push({
        pointer: `${at}/${pointer}`,
        detail: `${untrusted.join(', ')} can't go into work: it's untrusted input. Link the issue instead ({{trigger.issue.url}}).`,
      });
    }
  }
  return problems;
}

/**
 * An event step's problems: an event the catalogue doesn't list, a timeout
 * out of bounds, a condition over fields the event doesn't have, and
 * placeholders in its values that aren't the run's fields.
 */
function eventStepProblems(
  step: Extract<WorkflowStep, { type: 'event' }>,
  at: string,
  steps: WorkflowDefinition['steps'],
): Problem[] {
  const problems: Problem[] = [];
  if (step.timeout) {
    const ms = durationMs(step.timeout);
    if (ms === null || ms < MIN_DURATION || ms > MAX_DURATION) {
      problems.push({
        pointer: `${at}/timeout`,
        detail: 'A timeout is between 1 minute and 30 days, e.g. P2D.',
      });
    }
  }
  const entry = catalogueEntry(step.event);
  if (!entry) {
    problems.push({
      pointer: `${at}/event`,
      detail: `${step.event} isn't in the catalogue (GET /v1/automation-events).`,
    });
    return problems;
  }
  if (!step.when) return problems;
  const fields = fieldNamesOf(entry);
  problems.push(
    ...conditionProblems(step.when, `${at}/when`, (name) =>
      fields.includes(name)
        ? null
        : `${step.event} has no field ${name}: use ${fields.join(', ')}.`,
    ),
  );
  for (const { pointer, value } of conditionValues(step.when, `${at}/when`)) {
    const unknown = placeholdersIn(value).filter(
      (name) => !knownField(name, steps),
    );
    if (unknown.length > 0) {
      problems.push({ pointer, detail: unknown.map(fieldProblem).join(' ') });
    }
  }
  return problems;
}

/** A condition's string values (`equals`, `in`), with where each is. */
function conditionValues(
  condition: Condition,
  pointer: string,
): { pointer: string; value: string }[] {
  if (condition.not) return conditionValues(condition.not, `${pointer}/not`);
  for (const name of ['all', 'any'] as const) {
    const inner = condition[name];
    if (inner) {
      return inner.flatMap((entry, index) =>
        conditionValues(entry, `${pointer}/${name}/${index}`),
      );
    }
  }
  const values: { pointer: string; value: string }[] = [];
  if (typeof condition.equals === 'string') {
    values.push({ pointer: `${pointer}/equals`, value: condition.equals });
  }
  (condition.in ?? []).forEach((value, index) => {
    if (typeof value === 'string') {
      values.push({ pointer: `${pointer}/in/${index}`, value });
    }
  });
  return values;
}

/**
 * An event step's condition with the run's fields filled in: each
 * `{{name}}` in a string value becomes the scope's value (empty when it
 * has none). Untrusted fields too: the condition compares them, nothing
 * reads them as instructions.
 */
export function fillCondition(condition: Condition, scope: Scope): Condition {
  const fill = (value: unknown): unknown =>
    typeof value === 'string'
      ? value.replace(PLACEHOLDER, (_whole, name: string) => scope[name] ?? '')
      : value;
  if (condition.not) return { not: fillCondition(condition.not, scope) };
  if (condition.all) {
    return { all: condition.all.map((inner) => fillCondition(inner, scope)) };
  }
  if (condition.any) {
    return { any: condition.any.map((inner) => fillCondition(inner, scope)) };
  }
  return {
    ...condition,
    ...(condition.equals !== undefined
      ? { equals: fill(condition.equals) as Condition['equals'] }
      : {}),
    ...(condition.in !== undefined
      ? { in: condition.in.map(fill) as Condition['in'] }
      : {}),
  };
}

/** A loop of branch steps only (it would spin at once), or null. */
function branchLoop(steps: WorkflowDefinition['steps']): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const path: string[] = [];
  const visit = (key: string): string[] | null => {
    if (state.get(key) === 'done') return null;
    if (state.get(key) === 'visiting') {
      return [...path.slice(path.indexOf(key)), key];
    }
    state.set(key, 'visiting');
    path.push(key);
    for (const { key: next } of targetsOf(steps[key])) {
      if (steps[next]?.type !== 'branch') continue;
      const loop = visit(next);
      if (loop) return loop;
    }
    path.pop();
    state.set(key, 'done');
    return null;
  };
  for (const [key, step] of Object.entries(steps)) {
    if (step.type !== 'branch') continue;
    const loop = visit(key);
    if (loop) return loop;
  }
  return null;
}

/**
 * Whether a condition holds in a scope. A field the scope doesn't have (or
 * holds as null) doesn't `exist`; `equals: null` holds only for a field
 * that is there and null; other values compare as text, so `5` equals `"5"`.
 */
export function holds(condition: Condition, scope: Scope): boolean {
  if (condition.all) return condition.all.every((inner) => holds(inner, scope));
  if (condition.any) return condition.any.some((inner) => holds(inner, scope));
  if (condition.not) return !holds(condition.not, scope);
  const name = condition.field ?? '';
  const present = Object.prototype.hasOwnProperty.call(scope, name);
  const actual = present ? scope[name] : undefined;
  if (condition.exists !== undefined) {
    return condition.exists === (actual !== undefined && actual !== null);
  }
  if (condition.in !== undefined) {
    return (
      actual !== undefined &&
      actual !== null &&
      condition.in.some((value) => String(value) === actual)
    );
  }
  if (condition.equals === null) return present && actual === null;
  return (
    actual !== undefined &&
    actual !== null &&
    String(condition.equals) === actual
  );
}

/**
 * A run's scope: the trigger's fields as `trigger.*`, the latest result of
 * each step as `steps.<key>.<result>`, and the run's own IDs.
 */
export function scopeOf(run: {
  id: string;
  workflowId: string;
  automationId: string | null;
  fields: Record<string, string>;
  results: Record<string, StepResult>;
}): Scope {
  const scope: Scope = {
    'run.id': run.id,
    'workflow.id': run.workflowId,
    ...(run.automationId ? { 'automation.id': run.automationId } : {}),
  };
  for (const [name, value] of Object.entries(run.fields)) {
    scope[`trigger.${name}`] = value;
  }
  for (const [key, result] of Object.entries(run.results)) {
    for (const [name, value] of Object.entries(result)) {
      scope[`steps.${key}.${name}`] = value;
    }
  }
  return scope;
}

/**
 * A text with the scope filled in: a field the scope doesn't have is
 * empty, and an untrusted trigger field (the issue's title, docs/git.md
 * Untrusted input) is left as Hephaestus's own placeholder (`{{issue.title}}`),
 * filled in from the task's untrusted inputs.
 */
export function renderText(text: string, scope: Scope): string {
  return text.replace(PLACEHOLDER, (_whole, name: string) => {
    if (
      name.startsWith('trigger.') &&
      UNTRUSTED_FIELDS.has(name.slice('trigger.'.length))
    ) {
      return `{{${name.slice('trigger.'.length)}}}`;
    }
    return scope[name] ?? '';
  });
}
