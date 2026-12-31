import type {
  AgoraEvents,
  ArcheionEvents,
  DomainEvent,
  EpistemeEvents,
  ErgonEvents,
  InitiumEvents,
  KriterionEvents,
  HephaestusEvents,
  KairosEvents,
  PylonEvents,
  OrganizationPermission,
  PolisEvents,
  ProjectPermission,
  SynaxisEvents,
} from '@kerykes/core';

import type { NotificationType } from './notification.entities.js';

type Hephaestus = HephaestusEvents.HephaestusEventPayloads;
type Pylon = PylonEvents.PylonEventPayloads;
type Polis = PolisEvents.PolisEventPayloads;
type Ergon = ErgonEvents.ErgonEventPayloads;
type Kairos = KairosEvents.KairosEventPayloads;
type Episteme = EpistemeEvents.EpistemeEventPayloads;
type Initium = InitiumEvents.InitiumEventPayloads;
type Archeion = ArcheionEvents.ArcheionEventPayloads;
type Kriterion = KriterionEvents.KriterionEventPayloads;
type Agora = AgoraEvents.AgoraEventPayloads;
type Synaxis = SynaxisEvents.SynaxisEventPayloads;

/** Who a notification is for, before the permission check. */
export type Audience =
  /** One user: a task's requester, or someone just added. */
  | { kind: 'user'; sub: string }
  /** The project's approvers (organization admins when it has none). */
  | { kind: 'approvers'; projectId: string }
  /** The organization's owners and admins. */
  | { kind: 'organization-admins' }
  /** A person of the organization (Polis), through the user they're linked to. */
  | { kind: 'person'; personId: string }
  /** Persons of the organization (a resource's owners), each through their user. */
  | { kind: 'persons'; personIds: string[] }
  /**
   * Who reviews a work item in a project (Ergon): its reviewers, else the
   * person responsible for it, else the project's approvers; at each step
   * leaving out whoever caused the event.
   */
  | { kind: 'work-reviewers'; workItemId: string; projectId: string };

/**
 * What to tell whom about one event (docs/notifications.md,
 * Notifications), decided from the event alone; `NotificationsService`
 * resolves the audience, checks each recipient still holds `requires`, and
 * stores and sends it.
 */
export interface NotificationPlan {
  type: NotificationType;
  organizationId: string;
  projectId: string | null;
  taskId: string | null;
  audience: Audience;
  /**
   * What a recipient must hold now; null when the event itself grants it (a
   * new membership, which Kerykes's copy may not have applied yet). Emails
   * check again before they go (`NotificationsService.mayReceive`).
   */
  requires:
    | { project: ProjectPermission }
    | { organization: OrganizationPermission }
    | null;
  /** A path in Iris. */
  link: string;
  /** One notification per recipient and key. */
  groupKey: string;
  /** A user not to tell, because they did it themselves (Ergon's events). */
  except?: string | null;
  email: boolean;
  /**
   * The words, from Aether-os's own data only: never a task's title (it can
   * come from an issue, untrusted), an issue, or anything an agent wrote.
   */
  render(projectName: string | null): { title: string; body: string };
}

const FAILURE_REASONS: Record<
  Hephaestus['task.failed']['failureReason'],
  string
> = {
  agent_failed: 'the agent gave up',
  verification_failed: "its checks didn't pass",
  rejected: 'a reviewer rejected its outcome',
  timeout: 'it ran out of time',
  budget_exceeded: 'its budget ran out',
  infrastructure: 'Aether-os could not run it',
  subtask_failed: 'one of its subtasks failed',
  access_denied: "its service account isn't allowed to run it",
  policy_denied: 'a policy stopped it',
  scaffold_failed: "its scaffold couldn't be written",
};

const BUDGET_SCOPES: Record<Hephaestus['task.paused']['scope'], string> = {
  organization: "the organization's",
  project: "the project's",
  agent: "the agent's",
  task_tree: "the task's",
};

const inProject = (projectName: string | null) =>
  projectName ? `in ${projectName}` : 'in a project';

const taskLink = (organizationId: string, projectId: string, taskId: string) =>
  `/orgs/${organizationId}/projects/${projectId}/tasks/${taskId}`;

function usd(amount: string): string {
  const value = Number(amount);
  return Number.isFinite(value) ? `$${value.toFixed(2)}` : `$${amount}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** The plan for one event, or null when it tells nobody anything. */
export function planFor(
  event: DomainEvent<unknown>,
  source: string,
): NotificationPlan | null {
  const key = `${source}.${event.eventType}`;
  switch (key) {
    case 'hephaestus.task.awaiting-review':
      return reviewRequested(
        event as DomainEvent<Hephaestus['task.awaiting-review']>,
      );
    case 'hephaestus.task.failed':
      return taskFailed(event as DomainEvent<Hephaestus['task.failed']>);
    case 'hephaestus.task.succeeded':
      return taskSucceeded(event as DomainEvent<Hephaestus['task.succeeded']>);
    case 'hephaestus.task.paused':
      return taskPaused(event as DomainEvent<Hephaestus['task.paused']>);
    case 'hephaestus.council-plan.proposed':
      return planProposed(
        event as DomainEvent<Hephaestus['council-plan.proposed']>,
      );
    case 'pylon.budget.threshold-reached':
      return budgetThreshold(
        event as DomainEvent<Pylon['budget.threshold-reached']>,
      );
    case 'polis.membership.granted':
      return membershipGranted(
        event as DomainEvent<Polis['membership.granted']>,
      );
    case 'polis.person-invitation.accepted':
      return invitationAccepted(
        event as DomainEvent<Polis['person-invitation.accepted']>,
      );
    case 'polis.person-invitation.expired':
      return invitationExpired(
        event as DomainEvent<Polis['person-invitation.expired']>,
      );
    case 'polis.person-account.deleted':
      return personAccountDeleted(
        event as DomainEvent<Polis['person-account.deleted']>,
      );
    case 'polis.organization.deletion-requested':
      return organizationDeletionRequested(
        event as DomainEvent<Polis['organization.deletion-requested']>,
      );
    case 'polis.organization-export.ready':
      return organizationExportReady(
        event as DomainEvent<Polis['organization-export.ready']>,
      );
    case 'polis.organization-export.failed':
      return organizationExportFailed(
        event as DomainEvent<Polis['organization-export.failed']>,
      );
    case 'polis.project-membership.granted':
      return projectMembershipGranted(
        event as DomainEvent<Polis['project-membership.granted']>,
      );
    case 'ergon.work-assignment.changed':
      return workAssigned(
        event as DomainEvent<Ergon['work-assignment.changed']>,
      );
    case 'ergon.work-item.status-changed':
      return workReviewRequested(
        event as DomainEvent<Ergon['work-item.status-changed']>,
      );
    case 'episteme.knowledge-resource.review-due':
      return knowledgeReviewDue(
        event as DomainEvent<Episteme['knowledge-resource.review-due']>,
      );
    case 'episteme.knowledge-resource.expired':
      return knowledgeExpired(
        event as DomainEvent<Episteme['knowledge-resource.expired']>,
      );
    case 'episteme.knowledge-version.indexing-failed':
      return knowledgeIndexingFailed(
        event as DomainEvent<Episteme['knowledge-version.indexing-failed']>,
      );
    case 'kairos.workflow-run.approval-requested':
      return workflowApprovalRequested(
        event as DomainEvent<Kairos['workflow-run.approval-requested']>,
      );
    case 'initium.plan-application.stopped':
      return planApplicationStopped(
        event as DomainEvent<Initium['plan-application.stopped']>,
      );
    case 'kriterion.agent-version.regression-detected':
      return agentRegression(
        event as DomainEvent<Kriterion['agent-version.regression-detected']>,
      );
    case 'agora.skill-candidate.evaluated':
      return skillCandidateReady(
        event as DomainEvent<Agora['skill-candidate.evaluated']>,
      );
    case 'agora.skill-signal.declined':
      return skillSignalDeclined(
        event as DomainEvent<Agora['skill-signal.declined']>,
      );
    case 'synaxis.bot.failed':
      return meetingBotFailed(event as DomainEvent<Synaxis['bot.failed']>);
    case 'archeion.catalog-share.offered':
      return catalogShareOffered(
        event as DomainEvent<Archeion['catalog-share.offered']>,
      );
    default:
      return null;
  }
}

/**
 * Another organization offered one of its templates or starter kits to
 * this one (Archeion, docs/archeion.md, Sharing between organizations): the
 * receiving organization's owners and admins, who accept or decline it on
 * the share's page in Atlas (through Iris's redirect), emailed. Once per
 * offer: offering again after a revoke raises the share's version. Never
 * the item's name: another organization wrote it.
 */
function catalogShareOffered(
  event: DomainEvent<Archeion['catalog-share.offered']>,
): NotificationPlan | null {
  const { shareId, kind, organizationId } = event.payload;
  if (!organizationId || organizationId === event.organizationId) return null;
  const item = kind === 'starter-kit' ? 'starter kit' : 'template';
  return {
    type: 'catalog_share_offered',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'org:template:publish' },
    groupKey: `catalog-share:${shareId}:${event.aggregateVersion}`,
    email: true,
    link: `/orgs/${organizationId}/catalog/shares/${shareId}`,
    render: () => ({
      title: `A ${item} was shared with your organization`,
      body: `Another organization offered your organization one of its ${item}s. Nothing is added to your catalog until you accept it: look at its versions, then accept or decline it.`,
    }),
  };
}

const BOT_FAILURES: Record<string, string> = {
  not_admitted: 'nobody let it in from the waiting room',
  meeting_not_found: "the call's link didn't lead to a meeting",
  provider_refused: 'the meeting bot provider refused it',
  provider_unavailable: "the meeting bot provider couldn't be reached",
  timeout: "it didn't get into the call in time",
  removed: 'it was removed from the call',
};

/**
 * A meeting's notes bot failed (Synaxis, docs/synaxis.md, Bots): the
 * meeting's organizer, once per bot, emailed, so they can let it in or send
 * another. Never the meeting's title: people write it.
 */
function meetingBotFailed(
  event: DomainEvent<Synaxis['bot.failed']>,
): NotificationPlan | null {
  const { organizationId, projectId } = event;
  const { meetingId, botId, organizerId, failureReason } = event.payload;
  if (!organizationId) return null;
  const why = (failureReason && BOT_FAILURES[failureReason]) ?? 'it failed';
  return {
    type: 'meeting_bot_failed',
    organizationId,
    projectId: projectId ?? null,
    taskId: null,
    audience: { kind: 'user', sub: organizerId },
    requires: projectId
      ? { project: 'meeting:read' }
      : { organization: 'org:meeting:read' },
    groupKey: `meeting-bot:${botId}`,
    email: true,
    link: projectId
      ? `/orgs/${organizationId}/projects/${projectId}/meetings/${meetingId}`
      : `/orgs/${organizationId}/meetings/${meetingId}`,
    render: () => ({
      title: "Your meeting's notes bot didn't make it",
      body: `The notes bot sent to your meeting stopped: ${why}. Nothing more is recorded or transcribed by it. You can send another from the meeting's page.`,
    }),
  };
}

/**
 * Applying a provisioning plan stopped at a step (Initium): whoever applied
 * it, once per stop (the step and the code), emailed: they resume it on the
 * plan's page (Atlas's, through Iris). Never the plan's names or the
 * owner's detail, only the step's key and the code.
 */
function planApplicationStopped(
  event: DomainEvent<Initium['plan-application.stopped']>,
): NotificationPlan | null {
  const { organizationId } = event;
  const { applicationId, planId, userId, stoppedAt, code } = event.payload;
  if (!organizationId) return null;
  return {
    type: 'plan_application_stopped',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: userId },
    requires: { organization: 'org:template:read' },
    groupKey: `plan-application:${applicationId}:${event.aggregateVersion}`,
    email: true,
    link: `/orgs/${organizationId}/catalog/plans/${planId}`,
    render: () => ({
      title: 'A plan you applied stopped',
      body: `Applying a provisioning plan stopped at its ${stoppedAt ?? 'next'} step${code ? ` (${code})` : ''}. Fix what it needs, then resume it from the plan's page.`,
    }),
  };
}

type KnowledgeResource = Episteme['knowledge-resource.review-due']['resource'];

/** "A policy", "A runbook": the resource's type, never its title (people and agents write those). */
function aResource(resource: KnowledgeResource): string {
  const type = resource.knowledgeType.replace(/_/g, ' ');
  return `${/^[aeiou]/.test(type) ? 'An' : 'A'} ${type}`;
}

/** What a resource's owners need, and where it is in Iris. */
function forOwners(
  event: DomainEvent<unknown>,
  resource: KnowledgeResource,
): Pick<
  NotificationPlan,
  'organizationId' | 'projectId' | 'taskId' | 'audience' | 'requires' | 'link'
> | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const owners = resource.stewards
    .filter((steward) => steward.role === 'owner')
    .map((steward) => steward.personId);
  if (owners.length === 0) return null;
  return {
    organizationId,
    projectId: resource.projectId,
    taskId: null,
    audience: { kind: 'persons', personIds: owners },
    requires: resource.projectId
      ? { project: 'knowledge:read' }
      : { organization: 'org:knowledge:read' },
    link: `/orgs/${organizationId}/knowledge/${resource.id}`,
  };
}

const day = (iso: string) => iso.slice(0, 10);

/**
 * A resource's scheduled review came due (Episteme): its owners, once per
 * due date. It stays authoritative until one confirms it or publishes a
 * new version.
 */
function knowledgeReviewDue(
  event: DomainEvent<Episteme['knowledge-resource.review-due']>,
): NotificationPlan | null {
  const { resource, reviewDueAt } = event.payload;
  const target = forOwners(event, resource);
  if (!target) return null;
  return {
    ...target,
    type: 'knowledge_review_due',
    groupKey: `knowledge-review:${resource.id}:${reviewDueAt}`,
    email: true,
    render: () => ({
      title: `${aResource(resource)} you own is due for review`,
      body: `${aResource(resource)} you own was due for its review on ${day(reviewDueAt)}. Confirm it's still right, or publish a new version.`,
    }),
  };
}

/**
 * A resource expired (Episteme): no longer authoritative, and withdrawn
 * from what agents search, until a new version is published.
 */
function knowledgeExpired(
  event: DomainEvent<Episteme['knowledge-resource.expired']>,
): NotificationPlan | null {
  const { resource, expiresAt } = event.payload;
  const target = forOwners(event, resource);
  if (!target) return null;
  return {
    ...target,
    type: 'knowledge_expired',
    groupKey: `knowledge-expired:${resource.id}:${expiresAt}`,
    email: true,
    render: () => ({
      title: `${aResource(resource)} you own has expired`,
      body: `${aResource(resource)} you own expired on ${day(expiresAt)}: agents no longer find it. Publish a new version to bring it back.`,
    }),
  };
}

/**
 * Seshat couldn't index a resource's published version (Episteme): it stays
 * authoritative, but agents and searches don't find it. Its owners, once
 * per failure (Episteme announces a failure once, and again only after a
 * re-index fails too). Never Seshat's reason: the page shows it.
 */
function knowledgeIndexingFailed(
  event: DomainEvent<Episteme['knowledge-version.indexing-failed']>,
): NotificationPlan | null {
  const { resource, versionId, failedAt } = event.payload;
  const target = forOwners(event, resource);
  if (!target) return null;
  return {
    ...target,
    type: 'knowledge_indexing_failed',
    groupKey: `knowledge-indexing:${versionId}:${failedAt}`,
    email: true,
    render: () => ({
      title: `${aResource(resource)} you own couldn't be indexed`,
      body: `${aResource(resource)} you own is published, but it couldn't be indexed: agents and searches don't find it. Its page says why; ask for it to be indexed again once that's fixed.`,
    }),
  };
}

/**
 * A workflow run waiting at an approval step (docs/workflows.md), for the
 * project's approvers, once per step run. Never the step's title: it is
 * filled in from the trigger (an issue's author, a label). The link is the
 * run's page in Iris, where it's decided.
 */
function workflowApprovalRequested(
  event: DomainEvent<Kairos['workflow-run.approval-requested']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (!organizationId || !projectId) return null;
  return {
    type: 'workflow_approval_requested',
    organizationId,
    projectId,
    taskId: null,
    audience: { kind: 'approvers', projectId },
    requires: { project: 'task:approve' },
    link: `/orgs/${organizationId}/projects/${projectId}/workflows/${payload.workflowId}/runs/${payload.runId}`,
    groupKey: `workflow-approval:${payload.stepRunId}`,
    email: true,
    render: (projectName) => ({
      title: 'A workflow is waiting for your approval',
      body:
        `A workflow run ${inProject(projectName)} is waiting at its step ${payload.stepKey} for an approval.` +
        (payload.timeoutAt
          ? ` It stops waiting at ${payload.timeoutAt.replace('T', ' ').replace(/\.\d+Z$|Z$/, ' UTC')}.`
          : ''),
    }),
  };
}

/** Drafts waiting: one notification per task and review round. */
function reviewRequested(
  event: DomainEvent<Hephaestus['task.awaiting-review']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (!organizationId || !projectId) return null;
  const drafts = payload.draftArtifactIds.length;
  return {
    type: 'review_requested',
    organizationId,
    projectId,
    taskId: payload.taskId,
    audience: { kind: 'approvers', projectId },
    requires: { project: 'task:approve' },
    link: taskLink(organizationId, projectId, payload.taskId),
    groupKey: `review:${payload.taskId}:${payload.round}`,
    email: true,
    render: (projectName) => ({
      title: `${plural(drafts, 'draft')} waiting for your review`,
      body:
        `A task ${inProject(projectName)} has ${plural(drafts, 'draft')} to review` +
        (payload.round > 1 ? ` (round ${payload.round}).` : '.'),
    }),
  };
}

/**
 * A council's plan waiting for the person who started the session, the only
 * one who can decide on it (docs/councils.md, Planning and delegation); once
 * per plan. Never its title: the facilitator wrote it.
 */
function planProposed(
  event: DomainEvent<Hephaestus['council-plan.proposed']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (!organizationId || !projectId) return null;
  return {
    type: 'plan_review_requested',
    organizationId,
    projectId,
    taskId: null,
    audience: { kind: 'user', sub: payload.startedBy },
    requires: { project: 'session:use' },
    link: `/orgs/${organizationId}/projects/${projectId}/sessions/${payload.sessionId}`,
    groupKey: `plan:${payload.planId}`,
    email: true,
    render: (projectName) => ({
      title: 'A plan is waiting for your review',
      body: `A council ${inProject(projectName)} proposed a plan of ${plural(payload.entries, 'task')} (plan ${payload.number} of your session). Approve it, ask for changes or reject it on the session's page.`,
    }),
  };
}

/**
 * A failed task tree: told once, for its top-level task (a subtask's
 * failure fails its parents too), to the person who started it.
 */
function taskFailed(
  event: DomainEvent<Hephaestus['task.failed']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (
    !organizationId ||
    !projectId ||
    payload.taskId !== payload.topLevelTaskId
  ) {
    return null;
  }
  return {
    type: 'task_failed',
    organizationId,
    projectId,
    taskId: payload.taskId,
    audience: { kind: 'user', sub: payload.requestedBy },
    requires: { project: 'task:read' },
    link: taskLink(organizationId, projectId, payload.taskId),
    // Each failure: a retried task can fail again.
    groupKey: `failed:${payload.taskId}:${event.eventId}`,
    email: true,
    render: (projectName) => ({
      title: 'A task failed',
      body: `A task you started ${inProject(projectName)} failed: ${FAILURE_REASONS[payload.failureReason]}.`,
    }),
  };
}

/** A finished task tree, in the inbox only, for whoever started it. */
function taskSucceeded(
  event: DomainEvent<Hephaestus['task.succeeded']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (
    !organizationId ||
    !projectId ||
    payload.taskId !== payload.topLevelTaskId
  ) {
    return null;
  }
  return {
    type: 'task_succeeded',
    organizationId,
    projectId,
    taskId: payload.taskId,
    audience: { kind: 'user', sub: payload.requestedBy },
    requires: { project: 'task:read' },
    link: taskLink(organizationId, projectId, payload.taskId),
    groupKey: `succeeded:${payload.taskId}`,
    email: false,
    render: (projectName) => ({
      title: 'A task finished',
      body: `A task you started ${inProject(projectName)} succeeded.`,
    }),
  };
}

/**
 * Paused work, for whoever can raise the budget: the organization's owners
 * and admins (a project's admins are them too). Once per task tree and
 * budget a day, however many of its tasks pause.
 */
function taskPaused(
  event: DomainEvent<Hephaestus['task.paused']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (!organizationId || !projectId) return null;
  // A Date when emitted locally, an ISO string when it came over RabbitMQ.
  const day = new Date(event.occurredAt).toISOString().slice(0, 10);
  return {
    type: 'task_paused',
    organizationId,
    projectId,
    taskId: payload.taskId,
    audience: { kind: 'organization-admins' },
    requires: { project: 'task:read' },
    link: taskLink(organizationId, projectId, payload.taskId),
    groupKey: `paused:${payload.topLevelTaskId}:${payload.scope}:${day}`,
    email: true,
    render: (projectName) => ({
      title: 'Work paused: a budget ran out',
      body: `A task ${inProject(projectName)} paused because ${BUDGET_SCOPES[payload.scope]} budget ran out. It resumes when the budget has room again.`,
    }),
  };
}

/** 80% of a budget used, for the organization's owners and admins; once per budget and window. */
function budgetThreshold(
  event: DomainEvent<Pylon['budget.threshold-reached']>,
): NotificationPlan | null {
  const { organizationId, payload } = event;
  if (!organizationId) return null;
  const projectId =
    payload.scope === 'project'
      ? payload.scopeId
      : payload.scope === 'task_tree'
        ? event.projectId
        : null;
  if (payload.scope === 'task_tree' && !projectId) return null;
  const link =
    payload.scope === 'organization'
      ? `/orgs/${organizationId}/budget`
      : payload.scope === 'agent'
        ? `/orgs/${organizationId}/agents/${payload.scopeId}#budget`
        : payload.scope === 'project'
          ? `/orgs/${organizationId}/projects/${payload.scopeId}/settings#budget`
          : payload.scope === 'api_key'
            ? // An API key's (docs/agent-calls.md): its service account's
              // page in Atlas, through Iris's redirect.
              `/orgs/${organizationId}/members`
            : `${taskLink(organizationId, projectId!, payload.scopeId)}#budget`;
  return {
    type: 'budget_threshold',
    organizationId,
    projectId,
    taskId: payload.scope === 'task_tree' ? payload.scopeId : null,
    audience: { kind: 'organization-admins' },
    requires: projectId
      ? { project: 'task:read' }
      : { organization: 'org:read' },
    link,
    groupKey: `budget:${payload.budgetId}:${payload.windowStart ?? 'lifetime'}`,
    email: true,
    render: (projectName) => ({
      title: 'A budget is nearly used',
      body:
        `${usd(payload.spentUsd)} of ${usd(payload.limitUsd)} of ` +
        (payload.scope === 'project'
          ? `the budget of ${projectName ?? 'a project'}`
          : payload.scope === 'task_tree'
            ? `a task's budget ${inProject(projectName)}`
            : payload.scope === 'api_key'
              ? "an API key's budget"
              : `${BUDGET_SCOPES[payload.scope]} budget`) +
        (payload.windowStart ? ' this month' : '') +
        ' is used.',
    }),
  };
}

function membershipGranted(
  event: DomainEvent<Polis['membership.granted']>,
): NotificationPlan | null {
  const { payload } = event;
  if (payload.principal.sub_type !== 'user') return null;
  const organizationId = payload.scope.organizationId;
  return {
    type: 'membership_granted',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: payload.principal.sub },
    requires: null,
    link: `/orgs/${organizationId}`,
    groupKey: `membership:${payload.membershipId}`,
    email: true,
    render: () => ({
      title: 'You were added to an organization',
      body: `You can now work in it as ${payload.roles.join(', ')}.`,
    }),
  };
}

function projectMembershipGranted(
  event: DomainEvent<Polis['project-membership.granted']>,
): NotificationPlan | null {
  const { payload } = event;
  if (payload.principal.sub_type !== 'user') return null;
  const { organizationId, projectId } = payload.scope;
  return {
    type: 'membership_granted',
    organizationId,
    projectId,
    taskId: null,
    audience: { kind: 'user', sub: payload.principal.sub },
    requires: null,
    link: `/orgs/${organizationId}/projects/${projectId}`,
    groupKey: `project-membership:${payload.membershipId}`,
    email: true,
    render: (projectName) => ({
      title: 'You were added to a project',
      body: `You can now work ${inProject(projectName)} as ${payload.role}.`,
    }),
  };
}

const workLink = (
  organizationId: string,
  projectId: string | null,
  workItemId: string,
) =>
  projectId
    ? `/orgs/${organizationId}/projects/${projectId}/work/${workItemId}`
    : `/orgs/${organizationId}/work/${workItemId}`;

/** The user who caused an event, when it was one. */
const userActor = (event: DomainEvent<unknown>): string | null =>
  event.actor?.sub_type === 'user' ? event.actor.sub : null;

const WORK_ROLES: Record<
  Ergon['work-assignment.changed']['role'],
  { title: string; as: string }
> = {
  responsible: {
    title: 'Work was assigned to you',
    as: "You're now responsible for a work item",
  },
  reviewer: {
    title: "You're asked to review work",
    as: "You're now a reviewer of a work item",
  },
  contributor: {
    title: 'You were added to work',
    as: "You're now contributing to a work item",
  },
  observer: {
    title: "You're following work",
    as: "You're now following a work item",
  },
};

/**
 * A person given a role on work in Ergon, told through the user they're
 * linked to (nobody when they haven't signed up); not when they assigned
 * themselves. Emailed when they're responsible for it or review it. Never
 * the work's title or the reason: an agent or an issue can have written
 * them.
 */
function workAssigned(
  event: DomainEvent<Ergon['work-assignment.changed']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (
    !organizationId ||
    payload.change !== 'started' ||
    payload.assignee.kind !== 'person'
  ) {
    return null;
  }
  const role = WORK_ROLES[payload.role];
  return {
    type: 'work_assigned',
    organizationId,
    projectId,
    taskId: null,
    audience: { kind: 'person', personId: payload.assignee.id },
    requires: projectId
      ? { project: 'work:read' }
      : { organization: 'org:work:read' },
    link: workLink(organizationId, projectId, payload.workItemId),
    groupKey: `assignment:${payload.assignmentId}`,
    except: userActor(event),
    email: payload.role === 'responsible' || payload.role === 'reviewer',
    render: (projectName) => ({
      title: role.title,
      body: `${role.as} ${projectId ? inProject(projectName) : 'of the organization'}.`,
    }),
  };
}

/**
 * Work in a project moved to `in_review` (by a person, or by Ergon when its
 * agent's task succeeded), for whoever can decide on it; once per
 * submission. Work outside any project waits for Ergon to answer Kerykes
 * about it.
 */
function workReviewRequested(
  event: DomainEvent<Ergon['work-item.status-changed']>,
): NotificationPlan | null {
  const { organizationId, projectId, payload } = event;
  if (!organizationId || !projectId || payload.to !== 'in_review') {
    return null;
  }
  const workItemId = payload.workItem.id;
  return {
    type: 'work_review_requested',
    organizationId,
    projectId,
    taskId: null,
    audience: { kind: 'work-reviewers', workItemId, projectId },
    requires: { project: 'work:write' },
    link: workLink(organizationId, projectId, workItemId),
    groupKey: `work-review:${workItemId}:${event.aggregateVersion}`,
    except: userActor(event),
    email: true,
    render: (projectName) => ({
      title: 'Work is waiting for your review',
      body: `A work item ${inProject(projectName)} is ready for review. Approve it or ask for changes on its page.`,
    }),
  };
}

/**
 * A person someone invited joined (`../docs/invitations.md`, In Kerykes):
 * tell the inviter, if they may still invite people. Names no
 * one: the inviter finds who on the organization's members.
 */
function invitationAccepted(
  event: DomainEvent<Polis['person-invitation.accepted']>,
): NotificationPlan | null {
  const { payload } = event;
  if (!event.organizationId) return null;
  const organizationId = event.organizationId;
  return {
    type: 'invitation_accepted',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: payload.invitedBy },
    requires: { organization: 'member:manage' },
    link: `/orgs/${organizationId}/members`,
    groupKey: `invitation:${payload.invitationId}:accepted`,
    email: true,
    render: () => ({
      title: 'Someone you invited joined',
      body: `A person you invited joined the organization as ${payload.role}.`,
    }),
  };
}

/** An invitation someone sent expired before the person joined: tell them. */
function invitationExpired(
  event: DomainEvent<Polis['person-invitation.expired']>,
): NotificationPlan | null {
  const { payload } = event;
  if (!event.organizationId) return null;
  const organizationId = event.organizationId;
  return {
    type: 'invitation_expired',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: payload.invitedBy },
    requires: { organization: 'member:manage' },
    link: `/orgs/${organizationId}/members`,
    groupKey: `invitation:${payload.invitationId}:expired`,
    email: true,
    render: () => ({
      title: 'An invitation you sent expired',
      body: "A person you invited didn't join before the invitation expired. You can invite them again.",
    }),
  };
}

/**
 * The account one of the organization's persons was linked to was erased
 * (Polis's `person-account.deleted`, docs/deletion.md): its owners and
 * admins decide whether to delete the person or keep the record, on the
 * person's page in Atlas (through Iris's redirect). Never the person's
 * name: the email says which page.
 */
function personAccountDeleted(
  event: DomainEvent<Polis['person-account.deleted']>,
): NotificationPlan | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const { personId } = event.payload;
  return {
    type: 'person_account_deleted',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'member:manage' },
    link: `/orgs/${organizationId}/people/${personId}`,
    groupKey: `person-account-deleted:${personId}:${event.aggregateVersion}`,
    email: true,
    render: () => ({
      title: "A person's account was deleted",
      body: 'Someone in your organization deleted their Aether-os account. Their person is kept, without access: delete it, or keep the record of who they were.',
    }),
  };
}

/**
 * An owner asked for the organization to be deleted (Polis's
 * `organization.deletion-requested`, docs/deletion.md): every owner is told
 * when it will be, and that any of them can keep it from Settings until
 * then. Only owners (`org:delete`); Settings is Atlas's, through Iris's
 * redirect.
 */
function organizationDeletionRequested(
  event: DomainEvent<Polis['organization.deletion-requested']>,
): NotificationPlan | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const day = new Date(event.payload.deleteAfter);
  const when = Number.isNaN(day.getTime())
    ? 'after its grace period'
    : `on ${day.toISOString().slice(0, 10)}`;
  return {
    type: 'organization_deletion_requested',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'org:delete' },
    link: `/orgs/${organizationId}/settings`,
    groupKey: `organization-deletion:${event.aggregateVersion}`,
    email: true,
    render: () => ({
      title: 'Your organization is being deleted',
      body: `An owner asked for the organization to be deleted. Its work has stopped, and everything it holds will be deleted ${when}. Until then any owner can keep it, in the organization's Settings.`,
    }),
  };
}

/** An export's size, in words. */
const sizeInWords = (bytes: number) => {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit++;
  }
  return `${unit === 0 ? size : size.toFixed(1)} ${units[unit]}`;
};

/**
 * The organization's export is ready (Polis's `organization-export.ready`,
 * docs/export.md): whoever asked, while they're still an owner
 * (`org:export`), in the inbox and by email. It names the export and when
 * it expires, never a link to its files: they're downloaded from Atlas's
 * Settings, with a fresh sign-in.
 */
function organizationExportReady(
  event: DomainEvent<Polis['organization-export.ready']>,
): NotificationPlan | null {
  const { payload } = event;
  const organizationId = event.organizationId ?? payload.organizationId;
  const expires = new Date(payload.expiresAt);
  const until = Number.isNaN(expires.getTime())
    ? 'for a few days'
    : `until ${expires.toISOString().slice(0, 10)}`;
  return {
    type: 'organization_export_ready',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: payload.requestedBy },
    requires: { organization: 'org:export' },
    link: `/orgs/${organizationId}/settings`,
    groupKey: `organization-export:${payload.exportId}:ready`,
    email: true,
    render: () => ({
      title: "Your organization's export is ready",
      body: `The export you asked for (${sizeInWords(payload.sizeBytes)}) can be downloaded from the organization's Settings ${until}. Downloading it asks you to sign in again.`,
    }),
  };
}

/** The organization's export failed (Polis's `organization-export.failed`): whoever asked. */
function organizationExportFailed(
  event: DomainEvent<Polis['organization-export.failed']>,
): NotificationPlan | null {
  const { payload } = event;
  const organizationId = event.organizationId ?? payload.organizationId;
  const why =
    payload.reason === 'timed-out'
      ? `${payload.services.join(', ') || 'A service'} didn't answer in time`
      : `${payload.services.join(', ') || 'A service'} couldn't write its part`;
  return {
    type: 'organization_export_failed',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'user', sub: payload.requestedBy },
    requires: { organization: 'org:export' },
    link: `/orgs/${organizationId}/settings`,
    groupKey: `organization-export:${payload.exportId}:failed`,
    email: true,
    render: () => ({
      title: "Your organization's export failed",
      body: `The export you asked for couldn't be finished: ${why}. Nothing of it was kept; you can ask for another from the organization's Settings.`,
    }),
  };
}

const REGRESSED_AT: Record<string, string> = {
  successRate: 'succeeds less often',
  firstRoundPassRate: 'passes its checks first time less often',
};

const percentOf = ({ hits, count }: { hits: number; count: number }) =>
  `${count ? Math.round((hits / count) * 100) : 0}% (n = ${count})`;

/**
 * An agent's latest version does clearly worse on real tasks than the one
 * before it (Kriterion's `agent-version.regression-detected`,
 * docs/outcomes.md): the organization's owners and admins
 * (`org:insights:read`), once per version and measure, emailed, linked to
 * the agent's Outcomes page. Going back to the earlier version stays a
 * person's decision. Numbers only: Kerykes knows no agent's name.
 */
function agentRegression(
  event: DomainEvent<Kriterion['agent-version.regression-detected']>,
): NotificationPlan | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const { agentId, agentVersionId, measure, version, previous } = event.payload;
  return {
    type: 'agent_regression',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'org:insights:read' },
    link: `/orgs/${organizationId}/agents/${agentId}/outcomes`,
    groupKey: `agent-regression:${agentVersionId}:${measure}`,
    email: true,
    render: () => ({
      title: "An agent's new version is doing worse",
      body: `An agent's latest version ${REGRESSED_AT[measure] ?? 'does worse'} on real tasks than the version before it: ${percentOf(version)} against ${percentOf(previous)}, a difference beyond chance. Look at its outcomes; publishing the earlier version again is up to you.`,
    }),
  };
}

/**
 * A skill candidate was evaluated, or taken without evaluating it, and waits
 * for a person's decision (Agora's `skill-candidate.evaluated`,
 * docs/skill-evolution.md, Review): the organization's owners and admins
 * (`agent:publish`), once per revision, emailed, linked to the candidate's
 * page in Iris. Below the bar is said so; the skill's name is the
 * candidate's own (`^[a-z0-9-]+$`), never its files.
 */
function skillCandidateReady(
  event: DomainEvent<Agora['skill-candidate.evaluated']>,
): NotificationPlan | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const { candidateId, revision, name, status, evaluation, complete } =
    event.payload;
  const how =
    evaluation === 'not_evaluated'
      ? 'It was not evaluated; approving it means publishing it without evidence.'
      : status === 'below_bar'
        ? "It was evaluated and didn't meet the organization's bar."
        : complete
          ? "It was evaluated and meets the organization's bar."
          : "Its evaluation didn't complete; approving it means acknowledging that.";
  return {
    type: 'skill_candidate_ready',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'agent:publish' },
    link: `/orgs/${organizationId}/skill-candidates/${candidateId}`,
    groupKey: `skill-candidate:${candidateId}:${revision}`,
    email: true,
    render: () => ({
      title: `A skill candidate is waiting for review: ${name}`,
      body: `Revision ${revision} of a candidate for the skill ${name} is ready for your decision. ${how} Approve it, send it back with comments, or reject it.`,
    }),
  };
}

/**
 * Kriterion found where a skill would help, or a skill version struggling,
 * and the organization's skill evolution settings started nothing (Agora's
 * `skill-signal.declined`, docs/skill-evolution.md, Signals): the owners
 * and admins, who change the settings on Atlas's Skill evolution page (through
 * Iris's redirect). Once per signal; not emailed: it's advice, and the next
 * window brings it again while it holds.
 */
function skillSignalDeclined(
  event: DomainEvent<Agora['skill-signal.declined']>,
): NotificationPlan | null {
  const { organizationId } = event;
  if (!organizationId) return null;
  const { signalId, kind, reason, skillName, skillVersion } = event.payload;
  const what =
    kind === 'opportunity'
      ? 'Kriterion found work an agent does well without any skill: a skill could be learned from it.'
      : `Kriterion found version ${skillVersion ?? '?'} of the skill ${skillName ?? '?'} passing its checks first time too rarely.`;
  const why =
    reason === 'not_configured'
      ? "Skill evolution isn't set up, so no extraction was started."
      : reason === 'not_taken'
        ? "The settings don't start extractions from this kind of signal."
        : "This week's limit of extractions from signals was reached.";
  return {
    type: 'skill_signal_declined',
    organizationId,
    projectId: null,
    taskId: null,
    audience: { kind: 'organization-admins' },
    requires: { organization: 'org:manage' },
    link: `/orgs/${organizationId}/capabilities/skill-evolution`,
    groupKey: `skill-signal:${signalId}`,
    email: false,
    render: () => ({
      title:
        kind === 'opportunity'
          ? 'A skill could be learned, but nothing was started'
          : `A struggling skill wasn't improved: ${skillName ?? 'a skill'}`,
      body: `${what} ${why} Change the skill evolution settings to act on signals like this one.`,
    }),
  };
}
