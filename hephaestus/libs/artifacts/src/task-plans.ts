import { DomainError, type ApiTypes } from '@hephaestus/core';
import { taskBriefOf } from '@hephaestus/tasks';

type Entry = ApiTypes.TaskPlanEntry;

/** A plan as the agent submits it (docs/tasks.md, Task plans). */
export interface PlanInput {
  summary: string;
  entries: Entry[];
  outcomeEntryKey?: string | null;
}

/** At most this many entries in one plan. */
export const MAX_PLAN_ENTRIES = 20;
/** At most this many tasks under one top-level task, the top-level one too. */
export const MAX_TREE_TASKS = 100;
/**
 * How deep a plan may nest: a task this many levels below its top-level
 * task (which is level 0) can't plan.
 */
export const MAX_PLAN_DEPTH = 3;

const KEY = /^[a-z0-9][a-z0-9-]{0,62}$/;

/**
 * What's wrong with a plan, each problem a sentence the agent can act on;
 * empty when it can become subtasks: 1 to 20 entries with unique keys,
 * dependencies on other entries without cycles, an outcome entry that is
 * one of them, no `judge` checks (their evaluators aren't pinned), and each
 * entry's brief as a task's would be checked (`taskBriefOf`).
 */
export function planProblems(
  plan: PlanInput,
  hasRepository: boolean,
): string[] {
  const problems: string[] = [];
  const { entries } = plan;
  if (!plan.summary.trim()) {
    problems.push('Give a summary: the approach, in a few sentences.');
  }
  if (entries.length === 0 || entries.length > MAX_PLAN_ENTRIES) {
    problems.push(
      `A plan has 1 to ${MAX_PLAN_ENTRIES} entries; this one has ${entries.length}. Make each entry a piece of work one run can do.`,
    );
  }
  const keys = entries.map((entry) => entry.key);
  const seen = new Set<string>();
  for (const key of keys) {
    if (!KEY.test(key)) {
      problems.push(
        `The key ${JSON.stringify(key)} isn't lowercase letters, digits and dashes.`,
      );
    }
    if (seen.has(key)) problems.push(`The key ${key} is used twice.`);
    seen.add(key);
  }
  for (const entry of entries) {
    for (const dependency of entry.dependsOn ?? []) {
      if (dependency === entry.key) {
        problems.push(`${entry.key} depends on itself.`);
      } else if (!seen.has(dependency)) {
        problems.push(
          `${entry.key} depends on ${dependency}, which isn't an entry of the plan.`,
        );
      }
    }
    const judged = (entry.acceptanceCriteria ?? []).find(
      (criterion) => criterion.check.type === 'judge',
    );
    if (judged) {
      problems.push(
        `${entry.key}'s criterion ${judged.key} is a judge check; plans can't have those yet.`,
      );
    }
    try {
      taskBriefOf(entry, entry.acceptanceCriteria ?? [], hasRepository);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      problems.push(`${entry.key}: ${error.message}`);
    }
  }
  if (plan.outcomeEntryKey && !seen.has(plan.outcomeEntryKey)) {
    problems.push(
      `The outcome entry ${plan.outcomeEntryKey} isn't an entry of the plan.`,
    );
  }
  if (problems.length === 0) {
    const cycle = cycleOf(entries);
    if (cycle) {
      problems.push(
        `The entries depend on each other in a cycle: ${cycle.join(' → ')}.`,
      );
    }
  }
  return problems;
}

/** A cycle of dependencies (its keys, the first repeated at the end), or null. */
function cycleOf(entries: Entry[]): string[] | null {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const state = new Map<string, 'visiting' | 'done'>();
  const path: string[] = [];
  const visit = (key: string): string[] | null => {
    if (state.get(key) === 'done') return null;
    if (state.get(key) === 'visiting') {
      return [...path.slice(path.indexOf(key)), key];
    }
    state.set(key, 'visiting');
    path.push(key);
    for (const dependency of byKey.get(key)?.dependsOn ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    state.set(key, 'done');
    return null;
  };
  for (const entry of entries) {
    const cycle = visit(entry.key);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * The entries in an order to create them in: each after those it depends
 * on, otherwise as written. For a plan without problems.
 */
export function creationOrder(entries: Entry[]): Entry[] {
  const ordered: Entry[] = [];
  const placed = new Set<string>();
  while (ordered.length < entries.length) {
    const next = entries.find(
      (entry) =>
        !placed.has(entry.key) &&
        (entry.dependsOn ?? []).every((key) => placed.has(key)),
    );
    if (!next) throw new Error('The plan has a dependency cycle');
    ordered.push(next);
    placed.add(next.key);
  }
  return ordered;
}
