import { createHash } from 'node:crypto';

import type { ApiTypes, ErgonEvents, ProxenosEvents } from '@kairos/core';

import type {
  StoredAction,
  StoredIssueTrigger,
  StoredTaskTrigger,
  StoredTrigger,
  StoredWorkTrigger,
} from './automation.entity.js';
import type { WorkItem } from './ergon-client.js';
import { catalogueEntry, fieldNamesOf } from './events/catalogue.js';
import { SCHEDULE_FIELDS, scheduleProblems } from './schedules.js';

type IssueEvent = ProxenosEvents.GithubIssueOpened;
type AssignmentChanged = ErgonEvents.WorkAssignmentChanged;
type Permission = ApiTypes.RepositoryPermission;
type EventType = ApiTypes.GitHubIssueEventType;

/** Roles on a repository, weakest first (GitHub's). */
const ROLES: string[] = ['read', 'triage', 'write', 'maintain', 'admin'];

/** The fields `{{…}}` can name in an automation's task (docs/automations.md). */
export const FIELDS = [
  'issue.number',
  'issue.title',
  'issue.url',
  'repository',
  'author',
  'label',
] as const;

/** The fields a work trigger's concurrency key can name. */
export const WORK_FIELDS = [
  'workItem.id',
  'workItem.type',
  'agent.id',
] as const;

/** The fields a task outcome trigger's action can name. */
export const TASK_FIELDS = [
  'task.id',
  'task.topLevelId',
  'task.outcome',
  'task.failureReason',
  'task.budgetScope',
  'task.primaryArtifactId',
  'agent.id',
] as const;

/**
 * Who Hephaestus records as `requestedBy` for the tasks Kairos's commands
 * start: Kairos itself (Krepis's commands carry the service as their actor).
 */
export const KAIROS_SERVICE = 'kairos';

const PLACEHOLDER = /{{\s*([A-Za-z.]+)\s*}}/g;

/** Defaults filled in, so stored triggers are explicit. */
export function storedTrigger(
  trigger: ApiTypes.GitHubIssueTrigger,
): StoredIssueTrigger;
export function storedTrigger(
  trigger: ApiTypes.AutomationTrigger,
): StoredTrigger;
export function storedTrigger(
  trigger: ApiTypes.AutomationTrigger,
): StoredTrigger {
  if (trigger.type === 'schedule') {
    return {
      type: trigger.type,
      cron: trigger.cron.trim(),
      timezone: trigger.timezone ?? 'UTC',
      repositoryLinkId: trigger.repositoryLinkId ?? null,
    };
  }
  if (trigger.type === 'ergon.work-assigned') {
    return {
      type: trigger.type,
      agentId: trigger.agentId ?? null,
      repositoryLinkId: trigger.repositoryLinkId ?? null,
    };
  }
  if (trigger.type === 'event') {
    return {
      type: trigger.type,
      event: trigger.event,
      when: trigger.when ?? null,
      includeServiceAccounts: trigger.includeServiceAccounts ?? false,
      repositoryLinkId: trigger.repositoryLinkId ?? null,
    };
  }
  if (trigger.type === 'hephaestus.task') {
    return {
      type: trigger.type,
      outcomes: trigger.outcomes,
      agentId: trigger.agentId ?? null,
      failureReasons: trigger.failureReasons ?? null,
      includeSubtasks: trigger.includeSubtasks ?? false,
      includeAutomationTasks: trigger.includeAutomationTasks ?? false,
      repositoryLinkId: trigger.repositoryLinkId ?? null,
    };
  }
  return {
    type: trigger.type,
    event: trigger.event,
    repositoryLinkId: trigger.repositoryLinkId ?? null,
    label: trigger.label ?? null,
    minimumPermission: trigger.minimumPermission ?? 'write',
    includePullRequests: trigger.includePullRequests ?? false,
    includeAetherOs: trigger.includeAetherOs ?? false,
  };
}

/** Defaults filled in, so stored actions are explicit. */
export function storedAction(
  action: ApiTypes.AutomationAction,
  serviceAccountId: string,
): StoredAction {
  return {
    ...action,
    serviceAccountId,
    workInRepository: action.workInRepository ?? true,
    reviewArtifactKinds: action.reviewArtifactKinds ?? [],
    concurrency: action.concurrency ?? null,
    maxActiveTasks: action.maxActiveTasks ?? null,
  };
}

/** Problems with an action for its trigger, as JSON Pointers under `/action`. */
export function actionProblems(
  trigger: Pick<ApiTypes.AutomationTrigger, 'type'> & { event?: string },
  action: ApiTypes.AutomationAction,
): { pointer: string; detail: string }[] {
  const problems: { pointer: string; detail: string }[] = [];
  const work = trigger.type === 'ergon.work-assigned';
  const given = [
    action.task,
    action.template,
    action.plan,
    action.workflow,
  ].filter((entry) => entry !== undefined).length;
  if (work && (action.task || action.template || action.plan)) {
    problems.push({
      pointer: '/action',
      detail:
        "A work trigger's task is the work item's: give no task, template or plan (a workflow is fine).",
    });
  } else if (!work && given !== 1) {
    problems.push({
      pointer: '/action',
      detail: 'Give exactly one of task, template, plan and workflow.',
    });
  }
  if (action.workflow) {
    // Its steps set their own review kinds; a run-wide key isn't built yet.
    if (action.reviewArtifactKinds?.length) {
      problems.push({
        pointer: '/action/reviewArtifactKinds',
        detail:
          "A workflow's task steps say which artifacts need review: leave reviewArtifactKinds out.",
      });
    }
    if (action.reviewAgent) {
      problems.push({
        pointer: '/action/reviewAgent',
        detail: "A workflow's tasks take no reviewing agent yet: leave it out.",
      });
    }
    if (action.concurrency) {
      problems.push({
        pointer: '/action/concurrency',
        detail: "A workflow's tasks take no concurrency key: leave it out.",
      });
    }
  }
  if (action.reviewAgent && !action.workflow) {
    if (!action.reviewArtifactKinds?.length) {
      problems.push({
        pointer: '/action/reviewAgent',
        detail:
          'A reviewing agent looks at results a person approves: name their kinds in reviewArtifactKinds.',
      });
    }
    if (
      action.reviewAgent.agentId ===
      (action.task?.agentId ?? action.plan?.agentId)
    ) {
      problems.push({
        pointer: '/action/reviewAgent',
        detail: "An agent can't review its own work: choose another one.",
      });
    }
  }
  const fields: readonly string[] = work
    ? WORK_FIELDS
    : trigger.type === 'event'
      ? eventFields(trigger.event)
      : trigger.type === 'schedule'
        ? SCHEDULE_FIELDS
        : trigger.type === 'hephaestus.task'
          ? TASK_FIELDS
          : FIELDS;
  const texts: [string, string][] = [
    ...(action.task
      ? ([
          ['/action/task/title', action.task.title],
          ['/action/task/instructions', action.task.instructions],
        ] as [string, string][])
      : []),
    ...Object.entries(action.template?.inputs ?? {}).map(
      ([name, value]) =>
        [`/action/template/inputs/${name}`, value] as [string, string],
    ),
    ...(action.plan
      ? ([
          ['/action/plan/title', action.plan.title],
          ['/action/plan/instructions', action.plan.instructions],
        ] as [string, string][])
      : []),
    ...(action.concurrency
      ? ([['/action/concurrency/key', action.concurrency.key]] as [
          string,
          string,
        ][])
      : []),
  ];
  if (action.plan) problems.push(...planEntryProblems(action.plan));
  // A plan's other texts go to its subtasks, which get no untrusted inputs
  // (docs/tasks.md, Predefined plans): there only trusted fields.
  const planTexts = action.plan ? planTextsOf(action.plan) : [];
  for (const [pointer, text] of planTexts) {
    const untrusted = placeholdersIn(text).filter((name) =>
      UNTRUSTED_FIELDS.has(name),
    );
    if (untrusted.length > 0) {
      problems.push({
        pointer,
        detail: `${untrusted.map((name) => `{{${name}}}`).join(', ')} can be used only in the plan's own title and instructions, where the agent sees it as data.`,
      });
    }
  }
  for (const [pointer, text] of [...texts, ...planTexts]) {
    const unknown = placeholdersIn(text).filter(
      (name) => !fields.includes(name),
    );
    if (unknown.length > 0) {
      problems.push({
        pointer,
        detail: `Unknown fields ${unknown.map((name) => `{{${name}}}`).join(', ')}; use ${fields.map((name) => `{{${name}}}`).join(', ')}.`,
      });
    }
  }
  return problems;
}

/** An event trigger's fields; none for an event the catalogue doesn't list. */
function eventFields(event: string | undefined): string[] {
  const entry = event === undefined ? undefined : catalogueEntry(event);
  return entry ? fieldNamesOf(entry) : [];
}

/**
 * Problems with a trigger itself, as JSON Pointers under `/trigger`: a
 * schedule's expression and time zone (`scheduleProblems`).
 */
export function triggerProblems(
  trigger: ApiTypes.AutomationTrigger,
  now: Date,
): { pointer: string; detail: string }[] {
  if (
    trigger.type === 'hephaestus.task' &&
    trigger.failureReasons?.length &&
    !trigger.outcomes.includes('failed')
  ) {
    return [
      {
        pointer: '/trigger/failureReasons',
        detail: 'Failure reasons need `failed` among the outcomes.',
      },
    ];
  }
  if (trigger.type !== 'schedule') return [];
  const stored = storedTrigger(trigger);
  return stored.type === 'schedule' ? scheduleProblems(stored, now) : [];
}

export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]);
}

/**
 * Whether an event fires a trigger for a project, and with which of its
 * repository links (the task's repository); null when it doesn't fire.
 */
export function match(
  trigger: StoredTrigger,
  eventType: EventType,
  event: IssueEvent,
  projectId: string,
): { linkId: string } | null {
  if (trigger.type !== 'github.issue' || trigger.event !== eventType) {
    return null;
  }
  const link = event.links.find((entry) => entry.projectId === projectId);
  if (!link) return null;
  if (trigger.repositoryLinkId && trigger.repositoryLinkId !== link.linkId) {
    return null;
  }
  if (event.isPullRequest && !trigger.includePullRequests) return null;
  // No loops: Aether-os's own bot never fires an automation unless asked.
  if (event.fromAetherOs && !trigger.includeAetherOs) return null;
  if (!trusted(event.authorPermission, trigger.minimumPermission)) {
    return null;
  }
  if (trigger.label) {
    const labelled =
      eventType === 'github.issue.labeled'
        ? event.label === trigger.label
        : event.labels.includes(trigger.label);
    if (!labelled) return null;
  }
  return { linkId: link.linkId };
}

/**
 * Whether an assignment fires a work trigger of a project: an agent became
 * `responsible` for work in the project (the trigger's agent, if it names
 * one).
 */
export function matchesWork(
  trigger: StoredTrigger,
  change: AssignmentChanged,
  eventProjectId: string | null,
  projectId: string,
): trigger is StoredWorkTrigger {
  return (
    trigger.type === 'ergon.work-assigned' &&
    change.change === 'started' &&
    change.role === 'responsible' &&
    change.assignee.kind === 'agent' &&
    eventProjectId === projectId &&
    (trigger.agentId === null || trigger.agentId === change.assignee.id)
  );
}

/**
 * Why Kairos won't start an agent on the work it read (the run is
 * `skipped` with it), or null: it's gone, finished, or no longer that
 * agent's.
 */
export function workSkipReason(
  workItem: WorkItem | null,
  agentId: string,
): { code: string; message: string } | null {
  if (!workItem) {
    return {
      code: 'WORK_ITEM_NOT_FOUND',
      message: 'Ergon has no such work item.',
    };
  }
  if (workItem.status === 'done' || workItem.status === 'cancelled') {
    return {
      code: 'WORK_ITEM_CLOSED',
      message: `The work item is ${workItem.status}.`,
    };
  }
  if (
    workItem.responsible?.kind !== 'agent' ||
    workItem.responsible.id !== agentId
  ) {
    return {
      code: 'WORK_ITEM_REASSIGNED',
      message: 'The agent is no longer responsible for the work item.',
    };
  }
  return null;
}

/** A work item's fields for `{{…}}` (a work trigger's concurrency key, a workflow's `trigger.*`). */
export function workFieldsOf(
  workItem: WorkItem,
  agentId: string,
): Record<string, string> {
  return {
    'workItem.id': workItem.id,
    'workItem.type': workItem.type,
    'workItem.title': workItem.title,
    'agent.id': agentId,
  };
}

/**
 * The task a work item asks of its agent (Hephaestus's `CreateTaskRequest`
 * fields): its brief, its acceptance criteria (with the command that checks
 * them, else `manual`: people confirm those when they review), and its work
 * context.
 */
export function workTaskOf(workItem: WorkItem, agentId: string) {
  return {
    agentId,
    title: workItem.title.slice(0, 200),
    description: workItem.description.trim() || workItem.title,
    ...(workItem.requirements.length > 0
      ? { requirements: workItem.requirements }
      : {}),
    ...(workItem.expectedOutcome
      ? { expectedOutcome: workItem.expectedOutcome }
      : {}),
    ...(workItem.constraints.length > 0
      ? { constraints: workItem.constraints }
      : {}),
    ...(workItem.acceptanceCriteria.length > 0
      ? {
          acceptanceCriteria: workItem.acceptanceCriteria.map((criterion) => ({
            key: criterion.key,
            description: criterion.description.slice(0, 2000),
            check: criterion.check ?? { type: 'manual' as const },
          })),
        }
      : {}),
    workContext: {
      workItemId: workItem.id,
      organizationId: workItem.organizationId,
      agentId,
      departmentId: workItem.departmentId,
      teamId: workItem.teamId,
    },
  };
}

/** The author's role meets the least one required; unknown is untrusted. */
function trusted(
  actual: IssueEvent['authorPermission'],
  required: Permission,
): boolean {
  if (required === 'any') return true;
  if (!actual || actual === 'none') return false;
  return ROLES.indexOf(actual) >= ROLES.indexOf(required);
}

/** The event's fields for `{{…}}`. */
export function fieldsOf(event: IssueEvent): Record<string, string> {
  return {
    'issue.number': String(event.number),
    'issue.title': event.title,
    'issue.url': event.url,
    repository: event.repository,
    author: event.author.login,
    label: event.label ?? '',
  };
}

/**
 * Fields written by whoever opened the issue (docs/git.md, Untrusted input):
 * never pasted into a task's text, but sent to Hephaestus as untrusted
 * inputs, which the agent sees marked as data.
 */
export const UNTRUSTED_FIELDS: ReadonlySet<string> = new Set(['issue.title']);

/**
 * A task's text from the automation's: the event's fields filled in, but
 * the untrusted ones left as `{{name}}`, which Hephaestus fills in from the
 * task's untrusted inputs (`untrustedInputsOf`).
 */
export function renderForTask(
  text: string,
  fields: Record<string, string>,
): string {
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    UNTRUSTED_FIELDS.has(name)
      ? `{{${name}}}`
      : name in fields
        ? fields[name]
        : whole,
  );
}

/** The untrusted fields as Hephaestus's `untrustedInputs`, saying where they came from. */
export function untrustedInputsOf(
  fields: Record<string, string>,
): { name: string; source: string; value: string }[] {
  const source = `GitHub issue #${fields['issue.number']} in ${fields.repository}, opened by @${fields.author}`;
  return [...UNTRUSTED_FIELDS].map((name) => ({
    name,
    source,
    value: fields[name] ?? '',
  }));
}

/** Fills in `{{…}}` (unknown names were refused when the automation was saved). */
export function render(text: string, fields: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    name in fields ? fields[name] : whole,
  );
}

/**
 * The concurrency key sent to Hephaestus: the automation's own (two
 * automations never share one), with the event's fields filled in, at most
 * 200 characters (a long one is hashed).
 */
export function concurrencyKey(
  automationId: string,
  key: string,
  fields: Record<string, string>,
): string {
  const rendered = render(key, fields);
  return `${automationId}:${
    rendered.length <= 160
      ? rendered
      : createHash('sha256').update(rendered).digest('hex')
  }`;
}

/**
 * The automation's limit on its running tasks (`maxActiveTasks`, docs/tasks.md
 * Concurrency: per automation), as a task's `concurrencyLimit`: its own
 * group, so two automations never share one. Null for none.
 */
export function concurrencyLimit(
  automationId: string,
  maxActiveTasks: number | null,
): { group: string; maxActive: number } | null {
  return maxActiveTasks === null
    ? null
    : { group: `automation:${automationId}`, maxActive: maxActiveTasks };
}

export type TaskOutcome = 'failed' | 'succeeded' | 'paused';

/** What a task outcome trigger looks at in Hephaestus's event. */
export interface TaskOutcomeEvent {
  outcome: TaskOutcome;
  taskId: string;
  topLevelTaskId: string;
  agentId: string;
  requestedBy: string;
  failureReason: string | null;
  budgetScope: string | null;
  primaryArtifactId: string | null;
}

/**
 * Whether a task's outcome fires a task outcome trigger of a project, before
 * the loop rules that need Kairos's runs (`AutomationRunsService`): the
 * task is the project's, ended one of the trigger's ways (for one of its
 * failure reasons), was run by its agent, and is a top-level task unless
 * subtasks are included. A task an automation started (`requestedBy`
 * Kairos) only with `includeAutomationTasks`.
 */
export function matchesTaskOutcome(
  trigger: StoredTrigger,
  event: TaskOutcomeEvent,
  eventProjectId: string | null,
  projectId: string,
): trigger is StoredTaskTrigger {
  return (
    trigger.type === 'hephaestus.task' &&
    eventProjectId === projectId &&
    trigger.outcomes.includes(event.outcome) &&
    (trigger.agentId === null || trigger.agentId === event.agentId) &&
    // Failure reasons narrow failures only.
    (event.outcome !== 'failed' ||
      trigger.failureReasons === null ||
      (event.failureReason !== null &&
        (trigger.failureReasons as string[]).includes(event.failureReason))) &&
    (trigger.includeSubtasks || event.taskId === event.topLevelTaskId) &&
    (trigger.includeAutomationTasks || event.requestedBy !== KAIROS_SERVICE)
  );
}

/** A task outcome's fields for `{{…}}` (`TASK_FIELDS`); none are untrusted. */
export function taskOutcomeFieldsOf(
  event: TaskOutcomeEvent,
): Record<string, string> {
  return {
    'task.id': event.taskId,
    'task.topLevelId': event.topLevelTaskId,
    'task.outcome': event.outcome,
    'task.failureReason': event.failureReason ?? '',
    'task.budgetScope': event.budgetScope ?? '',
    'task.primaryArtifactId': event.primaryArtifactId ?? '',
    'agent.id': event.agentId,
  };
}

/**
 * The texts of a plan action that go into its plan (its summary, and its
 * entries' title, description, expected outcome and template inputs), by
 * JSON Pointer.
 */
export function planTextsOf(
  plan: ApiTypes.AutomationPlanAction,
): [string, string][] {
  const texts: [string, string][] = [['/action/plan/summary', plan.summary]];
  plan.entries.forEach((entry, index) => {
    const at = `/action/plan/entries/${index}`;
    for (const name of ['title', 'description', 'expectedOutcome']) {
      if (typeof entry[name] === 'string') {
        texts.push([`${at}/${name}`, entry[name]]);
      }
    }
    for (const [name, value] of Object.entries(templateInputsOf(entry))) {
      texts.push([`${at}/template/inputs/${name}`, value]);
    }
  });
  return texts;
}

/** An entry's template inputs, when it has a template with string inputs. */
function templateInputsOf(
  entry: Record<string, unknown>,
): Record<string, string> {
  const template = entry.template as { inputs?: unknown } | undefined;
  const inputs = template?.inputs;
  if (!inputs || typeof inputs !== 'object') return {};
  return Object.fromEntries(
    Object.entries(inputs).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
  );
}

/** A plan action's plan with the event's fields filled in (`renderForTask`). */
export function renderPlan(
  plan: ApiTypes.AutomationPlanAction,
  fields: Record<string, string>,
): {
  summary: string;
  entries: Record<string, unknown>[];
  milestones?: Record<string, unknown>[];
  outcomeEntryKey?: string | null;
} {
  const render = (text: string) => renderForTask(text, fields);
  return {
    summary: render(plan.summary),
    entries: plan.entries.map((entry) => {
      const rendered: Record<string, unknown> = { ...entry };
      for (const name of ['title', 'description', 'expectedOutcome']) {
        if (typeof entry[name] === 'string') {
          rendered[name] = render(entry[name]);
        }
      }
      const inputs = templateInputsOf(entry);
      if (Object.keys(inputs).length > 0) {
        rendered.template = {
          ...(entry.template as Record<string, unknown>),
          inputs: Object.fromEntries(
            Object.entries(inputs).map(([name, value]) => [
              name,
              render(value),
            ]),
          ),
        };
      }
      return rendered;
    }),
    ...(plan.milestones ? { milestones: plan.milestones } : {}),
    ...(plan.outcomeEntryKey !== undefined
      ? { outcomeEntryKey: plan.outcomeEntryKey }
      : {}),
  };
}

const ENTRY_KEY = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** What a plan's entries need for Kairos to save it; Hephaestus checks the rest. */
function planEntryProblems(
  plan: ApiTypes.AutomationPlanAction,
): { pointer: string; detail: string }[] {
  const problems: { pointer: string; detail: string }[] = [];
  const keys = new Set<string>();
  plan.entries.forEach((entry, index) => {
    const at = `/action/plan/entries/${index}`;
    const { key, title, description } = entry;
    if (typeof key !== 'string' || !ENTRY_KEY.test(key)) {
      problems.push({
        pointer: `${at}/key`,
        detail: 'A key of lower-case letters, digits and dashes, at most 63.',
      });
    } else if (keys.has(key)) {
      problems.push({ pointer: `${at}/key`, detail: `${key} is used twice.` });
    } else {
      keys.add(key);
    }
    if (typeof title !== 'string' || title.length < 1 || title.length > 200) {
      problems.push({
        pointer: `${at}/title`,
        detail: 'A title of 1 to 200 characters.',
      });
    }
    if (
      typeof description !== 'string' ||
      description.length < 1 ||
      description.length > 100000
    ) {
      problems.push({
        pointer: `${at}/description`,
        detail: 'A description of 1 to 100,000 characters.',
      });
    }
  });
  if (
    typeof plan.outcomeEntryKey === 'string' &&
    !keys.has(plan.outcomeEntryKey)
  ) {
    problems.push({
      pointer: '/action/plan/outcomeEntryKey',
      detail: 'Name one of the entries.',
    });
  }
  return problems;
}
