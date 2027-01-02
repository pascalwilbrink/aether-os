import { DomainError, type ApiTypes } from '@hephaestus/core';
import { taskBriefOf } from '@hephaestus/tasks';

type Entry = ApiTypes.TaskPlanEntry;

/** A plan as the agent submits it (docs/tasks.md, Task plans). */
export interface PlanInput {
  summary: string;
  entries: Entry[];
  outcomeEntryKey?: string | null;
  milestones?: ApiTypes.TaskPlanMilestone[];
}

/**
 * What of the planning task its entries can take on (`satisfies`): its
 * requirements and constraints, and its criteria that check them.
 */
export interface PlanParent {
  requirements: ApiTypes.TaskItem[];
  constraints: ApiTypes.TaskItem[];
  acceptanceCriteria: ApiTypes.AcceptanceCriterion[];
}

const NO_PARENT: PlanParent = {
  requirements: [],
  constraints: [],
  acceptanceCriteria: [],
};

/** At most this many entries in one plan. */
export const MAX_PLAN_ENTRIES = 20;
/** At most this many milestones in one plan. */
export const MAX_PLAN_MILESTONES = 10;
/** At most this many tasks under one top-level task, the top-level one too. */
export const MAX_TREE_TASKS = 100;
/**
 * How deep a plan may nest: a task this many levels below its top-level
 * task (which is level 0) can't plan, and no plan makes tasks below it.
 */
export const MAX_PLAN_DEPTH = 3;
/** How many levels of groups a plan may have (`parentKey`). */
export const MAX_PLAN_NESTING = 2;

const KEY = /^[a-z0-9][a-z0-9-]{0,62}$/;

/**
 * What's wrong with a plan, each problem a sentence the agent can act on;
 * empty when it can become subtasks: 1 to 20 entries with unique keys,
 * dependencies on other entries without cycles, groups (`parentKey`) at
 * most two deep that don't run themselves, milestones that exist and don't
 * depend on each other in a cycle, an outcome entry that is one of the
 * top-level entries, no `judge` checks (their evaluators aren't pinned),
 * each entry's brief as a task's would be checked (`taskBriefOf`), and
 * what entries take on of the planning task (`satisfies`, `parent`).
 */
export function planProblems(
  plan: PlanInput,
  hasRepository: boolean,
  parent: PlanParent = NO_PARENT,
): string[] {
  const problems: string[] = [];
  const { entries } = plan;
  const milestones = plan.milestones ?? [];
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
  problems.push(...milestoneProblems(milestones, entries));
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const groups = groupKeys(entries);
  let nestingKnown = true;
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
    if (entry.parentKey != null) {
      if (entry.parentKey === entry.key) {
        problems.push(`${entry.key} is part of itself.`);
        nestingKnown = false;
      } else if (!byKey.has(entry.parentKey)) {
        problems.push(
          `${entry.key} is part of ${entry.parentKey}, which isn't an entry of the plan.`,
        );
        nestingKnown = false;
      }
    }
    if (groups.has(entry.key)) {
      const runs = [
        entry.agentId ? 'an agent' : null,
        entry.template ? 'a template' : null,
        entry.deliverables?.length ? 'deliverables' : null,
        entry.acceptanceCriteria?.length ? 'acceptance criteria' : null,
        entry.inputFiles?.length ? 'input files' : null,
        entry.inputs?.length ? 'inputs' : null,
        entry.satisfies?.length ? 'requirements to satisfy' : null,
      ].filter((part) => part !== null);
      if (runs.length > 0) {
        problems.push(
          `${entry.key} has parts, so it doesn't run itself: give its parts ${runs.join(', ')} instead.`,
        );
      }
    }
    if (entry.template && entry.agentId) {
      problems.push(
        `${entry.key} is made from a template, which names its agent: leave out agentId.`,
      );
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
      // With what it takes on of the planning task, as its subtask has it.
      const brief = { ...entry, ...satisfiedBy(entry, parent) };
      taskBriefOf(brief, brief.acceptanceCriteria, hasRepository);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      problems.push(`${entry.key}: ${error.message}`);
    }
  }
  if (plan.outcomeEntryKey) {
    const outcome = byKey.get(plan.outcomeEntryKey);
    if (!outcome) {
      problems.push(
        `The outcome entry ${plan.outcomeEntryKey} isn't an entry of the plan.`,
      );
    } else if (outcome.parentKey != null) {
      problems.push(
        `The outcome entry ${plan.outcomeEntryKey} is part of ${outcome.parentKey}; name an entry that is part of no other.`,
      );
    }
  }
  problems.push(...satisfiesProblems(entries, groups, parent));
  if (problems.length > 0 || !nestingKnown) return problems;
  const parentCycle = cycleOf(
    new Map(
      entries.map((entry) => [
        entry.key,
        entry.parentKey != null ? [entry.parentKey] : [],
      ]),
    ),
  );
  if (parentCycle) {
    return [
      `The entries are parts of each other in a cycle: ${parentCycle.join(' → ')}.`,
    ];
  }
  for (const entry of entries) {
    const depth = ancestorsOf(entry, byKey).length;
    if (depth > MAX_PLAN_NESTING) {
      problems.push(
        `${entry.key} is ${depth} groups deep; groups nest at most ${MAX_PLAN_NESTING} deep.`,
      );
    }
    const family = new Set([
      ...ancestorsOf(entry, byKey),
      ...descendantsOf(entry.key, entries),
    ]);
    for (const dependency of entry.dependsOn ?? []) {
      if (family.has(dependency)) {
        problems.push(
          `${entry.key} depends on ${dependency}, which it is part of or which is part of it.`,
        );
      }
    }
  }
  if (problems.length > 0) return problems;
  // Depending on a group waits for all its parts, so cycles are looked for
  // with groups replaced by what they're made of.
  const dependencies = effectiveDependencies(plan);
  const expanded = new Map(
    entries.map((entry) => [
      entry.key,
      dependencies
        .get(entry.key)!
        .flatMap((key) =>
          groups.has(key) ? [key, ...descendantsOf(key, entries)] : [key],
        ),
    ]),
  );
  const cycle = cycleOf(expanded);
  if (cycle) {
    problems.push(
      `The entries depend on each other in a cycle: ${cycle.join(' → ')}.`,
    );
  }
  problems.push(...inputProblems(entries, dependencies, groups));
  return problems;
}

/**
 * Each `satisfies` names the planning task's requirements or constraints,
 * once, without clashing with the entry's own keys or criteria; and once
 * any entry names one, every requirement is taken on by some entry that
 * runs, so the plan accounts for all of them (constraints are optional).
 */
function satisfiesProblems(
  entries: Entry[],
  groups: Set<string>,
  parent: PlanParent,
): string[] {
  const problems: string[] = [];
  const known = new Set(
    [...parent.requirements, ...parent.constraints].map((item) => item.key),
  );
  const taken = new Set<string>();
  for (const entry of entries) {
    const keys = entry.satisfies ?? [];
    const seen = new Set<string>();
    for (const key of keys) {
      if (seen.has(key)) {
        problems.push(`${entry.key} names ${key} in satisfies twice.`);
        continue;
      }
      seen.add(key);
      if (!known.has(key)) {
        problems.push(
          `${entry.key} satisfies ${key}, which isn't one of your task's requirements or constraints${known.size > 0 ? ` (${[...known].join(', ')})` : ''}.`,
        );
        continue;
      }
      if (!groups.has(entry.key)) taken.add(key);
      const own = [...(entry.requirements ?? []), ...(entry.constraints ?? [])];
      if (own.some((item) => item.key === key)) {
        problems.push(
          `${entry.key} has its own requirement or constraint ${key} and satisfies yours: name it in one place.`,
        );
      }
      const criteria = new Set(
        (entry.acceptanceCriteria ?? []).map((criterion) => criterion.key),
      );
      for (const criterion of parent.acceptanceCriteria) {
        if (criterion.requirementKey === key && criteria.has(criterion.key)) {
          problems.push(
            `${entry.key} has a criterion ${criterion.key}, and so has the requirement ${key} it satisfies: rename its own.`,
          );
        }
      }
    }
  }
  const used = entries.some((entry) => (entry.satisfies ?? []).length > 0);
  const missing = parent.requirements
    .map((item) => item.key)
    .filter((key) => !taken.has(key));
  if (used && missing.length > 0) {
    problems.push(
      `No entry satisfies ${missing.join(', ')}: every requirement of your task needs an entry that takes it on.`,
    );
  }
  return problems;
}

/**
 * What an entry takes on of the planning task (`satisfies`): the named
 * requirements and constraints, added to its own, and the planning task's
 * criteria that check them, so its subtask is verified on them.
 */
export function satisfiedBy(
  entry: Entry,
  parent: PlanParent,
): Required<
  Pick<Entry, 'requirements' | 'constraints' | 'acceptanceCriteria'>
> {
  const keys = new Set(entry.satisfies ?? []);
  return {
    requirements: [
      ...(entry.requirements ?? []),
      ...parent.requirements.filter((item) => keys.has(item.key)),
    ],
    constraints: [
      ...(entry.constraints ?? []),
      ...parent.constraints.filter((item) => keys.has(item.key)),
    ],
    acceptanceCriteria: [
      ...(entry.acceptanceCriteria ?? []),
      ...parent.acceptanceCriteria
        .filter(
          (criterion) =>
            !!criterion.requirementKey && keys.has(criterion.requirementKey),
        )
        .map(({ key, description, requirementKey, check }) => ({
          key,
          description,
          requirementKey,
          check,
        })),
    ],
  };
}

/**
 * Each entry's `inputs` name entries its task waits for (so they've
 * succeeded before it starts), once each, and a deliverable the named entry
 * has (a template's deliverables aren't known here; a group has none).
 */
function inputProblems(
  entries: Entry[],
  dependencies: Map<string, string[]>,
  groups: Set<string>,
): string[] {
  const problems: string[] = [];
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const input of entry.inputs ?? []) {
      const id = `${input.entryKey}/${input.deliverableKey ?? ''}`;
      if (seen.has(id)) {
        problems.push(`${entry.key} names the input ${id} twice.`);
        continue;
      }
      seen.add(id);
      const source = byKey.get(input.entryKey);
      if (!source) {
        problems.push(
          `${entry.key} takes an input from ${input.entryKey}, which isn't an entry of the plan.`,
        );
      } else if (!dependencies.get(entry.key)!.includes(input.entryKey)) {
        problems.push(
          `${entry.key} takes an input from ${input.entryKey} without waiting for it: add it to ${entry.key}'s dependsOn.`,
        );
      } else if (input.deliverableKey && groups.has(input.entryKey)) {
        problems.push(
          `${entry.key} takes the deliverable ${input.deliverableKey} of ${input.entryKey}, a group, which has no deliverables: name the part that has it.`,
        );
      } else if (
        input.deliverableKey &&
        !source.template &&
        !(source.deliverables ?? []).some(
          (deliverable) => deliverable.key === input.deliverableKey,
        )
      ) {
        problems.push(
          `${entry.key} takes the deliverable ${input.deliverableKey} of ${input.entryKey}, which has no such deliverable.`,
        );
      }
    }
  }
  return problems;
}

function milestoneProblems(
  milestones: ApiTypes.TaskPlanMilestone[],
  entries: Entry[],
): string[] {
  const problems: string[] = [];
  if (milestones.length > MAX_PLAN_MILESTONES) {
    problems.push(
      `A plan has at most ${MAX_PLAN_MILESTONES} milestones; this one has ${milestones.length}.`,
    );
  }
  const keys = new Set<string>();
  for (const milestone of milestones) {
    if (!KEY.test(milestone.key)) {
      problems.push(
        `The milestone key ${JSON.stringify(milestone.key)} isn't lowercase letters, digits and dashes.`,
      );
    }
    if (keys.has(milestone.key)) {
      problems.push(`The milestone key ${milestone.key} is used twice.`);
    }
    keys.add(milestone.key);
  }
  for (const milestone of milestones) {
    for (const dependency of milestone.dependsOn ?? []) {
      if (dependency === milestone.key) {
        problems.push(`The milestone ${milestone.key} depends on itself.`);
      } else if (!keys.has(dependency)) {
        problems.push(
          `The milestone ${milestone.key} depends on ${dependency}, which isn't a milestone of the plan.`,
        );
      }
    }
    if (!entries.some((entry) => entry.milestoneKey === milestone.key)) {
      problems.push(
        `The milestone ${milestone.key} has no entries; give it some or leave it out.`,
      );
    }
  }
  for (const entry of entries) {
    if (entry.milestoneKey != null && !keys.has(entry.milestoneKey)) {
      problems.push(
        `${entry.key} belongs to the milestone ${entry.milestoneKey}, which isn't a milestone of the plan.`,
      );
    }
  }
  if (problems.length === 0) {
    const cycle = cycleOf(
      new Map(milestones.map((m) => [m.key, m.dependsOn ?? []])),
    );
    if (cycle) {
      problems.push(
        `The milestones depend on each other in a cycle: ${cycle.join(' → ')}.`,
      );
    }
  }
  return problems;
}

/** The keys of entries that have parts (groups). */
export function groupKeys(entries: Entry[]): Set<string> {
  return new Set(
    entries.flatMap((entry) =>
      entry.parentKey != null ? [entry.parentKey] : [],
    ),
  );
}

/** The groups an entry is part of, nearest first. */
function ancestorsOf(entry: Entry, byKey: Map<string, Entry>): string[] {
  const ancestors: string[] = [];
  let parent = entry.parentKey;
  while (parent != null && !ancestors.includes(parent)) {
    ancestors.push(parent);
    parent = byKey.get(parent)?.parentKey;
  }
  return ancestors;
}

/** Every entry that is part of `key`, at any depth. */
function descendantsOf(key: string, entries: Entry[]): string[] {
  const found: string[] = [];
  const queue = [key];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const entry of entries) {
      if (entry.parentKey === current && !found.includes(entry.key)) {
        found.push(entry.key);
        queue.push(entry.key);
      }
    }
  }
  return found;
}

/**
 * What each entry's task waits for, by entry key: its own `dependsOn`, the
 * entries of the milestones its milestone depends on, and what the groups
 * it is part of wait for (a group's task waits for nothing itself: its
 * parts do). For a plan without problems.
 */
export function effectiveDependencies(plan: PlanInput): Map<string, string[]> {
  const { entries } = plan;
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const milestones = new Map(
    (plan.milestones ?? []).map((milestone) => [milestone.key, milestone]),
  );
  const own = (entry: Entry): string[] => {
    const prerequisites =
      entry.milestoneKey != null
        ? (milestones.get(entry.milestoneKey)?.dependsOn ?? [])
        : [];
    return [
      ...(entry.dependsOn ?? []),
      ...entries
        .filter(
          (other) =>
            other.milestoneKey != null &&
            prerequisites.includes(other.milestoneKey),
        )
        .map((other) => other.key),
    ];
  };
  const result = new Map<string, string[]>();
  for (const entry of entries) {
    const all = [
      ...own(entry),
      ...ancestorsOf(entry, byKey).flatMap((key) => own(byKey.get(key)!)),
    ];
    result.set(
      entry.key,
      [...new Set(all)].filter((key) => key !== entry.key),
    );
  }
  return result;
}

/** A cycle in a graph (its keys, the first repeated at the end), or null. */
function cycleOf(edges: Map<string, string[]>): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const path: string[] = [];
  const visit = (key: string): string[] | null => {
    if (state.get(key) === 'done') return null;
    if (state.get(key) === 'visiting') {
      return [...path.slice(path.indexOf(key)), key];
    }
    state.set(key, 'visiting');
    path.push(key);
    for (const next of edges.get(key) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    state.set(key, 'done');
    return null;
  };
  for (const key of edges.keys()) {
    const cycle = visit(key);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * The entries in an order to create them in: each after the group it is
 * part of and those its task waits for (`effectiveDependencies`, a group's
 * task waiting for nothing), otherwise as written. For a plan without
 * problems.
 */
export function creationOrder(
  entries: Entry[],
  milestones: ApiTypes.TaskPlanMilestone[] = [],
): Entry[] {
  const groups = groupKeys(entries);
  const dependencies = effectiveDependencies({
    summary: '',
    entries,
    milestones,
  });
  const ordered: Entry[] = [];
  const placed = new Set<string>();
  while (ordered.length < entries.length) {
    const next = entries.find(
      (entry) =>
        !placed.has(entry.key) &&
        (entry.parentKey == null || placed.has(entry.parentKey)) &&
        (groups.has(entry.key) ? [] : dependencies.get(entry.key)!).every(
          (key) => placed.has(key),
        ),
    );
    if (!next) throw new Error('The plan has a dependency cycle');
    ordered.push(next);
    placed.add(next.key);
  }
  return ordered;
}

/** How many groups deep the plan's deepest entry is (0 without groups). */
export function planNesting(entries: Entry[]): number {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  return Math.max(
    0,
    ...entries.map((entry) => ancestorsOf(entry, byKey).length),
  );
}
