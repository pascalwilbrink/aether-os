import type {
  AgoraEvents,
  DomainEvent,
  ErgonEvents,
  HephaestusEvents,
  KriterionEvents,
  ProxenosEvents,
  SeshatEvents,
  SynaxisEvents,
} from '@kairos/core';

/**
 * The platform's events an automation can fire on (docs/automations.md, The
 * platform's events): a curated list, never every event on the bus. Each
 * entry names its fields and reads them from the payload with accessors
 * typed against the service's generated event types, so a field renamed in
 * a contract fails Kairos's build rather than going quietly empty.
 */

/** A field's value as read from an event; null or undefined is missing. */
type Value = string | number | boolean | null | undefined;

interface FieldSpec<P> {
  description: string;
  read: (payload: P) => Value;
}

/** Where a catalogue event fires: a project, with the repository link to work in. */
export interface EventProject {
  projectId: string;
  linkId: string | null;
}

export interface CatalogueEntry<P = unknown> {
  /** `<service>.<event type>`: the trigger's `event`, and Kairos's local event. */
  event: string;
  /** The publishing service, as Krepis's subscriptions name it. */
  service: string;
  /** The event type on the service's exchange (the routing key). */
  eventType: string;
  summary: string;
  fields: Record<string, FieldSpec<P>>;
  /** The projects whose automations the event can fire. */
  projects: (event: DomainEvent<P>) => EventProject[];
  /**
   * Whether Aether-os itself caused it where the envelope's actor doesn't
   * say so (its bot's pushes): treated like a service account's event.
   */
  byAetherOs?: (payload: P) => boolean;
}

/** The event's own project, if it has one. */
function envelopeProject<P>(event: DomainEvent<P>): EventProject[] {
  return event.projectId ? [{ projectId: event.projectId, linkId: null }] : [];
}

function entry<P>(spec: CatalogueEntry<P>): CatalogueEntry {
  return spec as unknown as CatalogueEntry;
}

type WorkItem = ErgonEvents.WorkItemCreated['workItem'];

function workItemFields<P>(
  read: (payload: P) => WorkItem,
): Record<string, FieldSpec<P>> {
  return {
    'workItem.id': { description: 'The work item.', read: (p) => read(p).id },
    'workItem.type': {
      description: "Its type (the API's `WorkItemType`).",
      read: (p) => read(p).type,
    },
    'workItem.title': {
      description: 'Its title.',
      read: (p) => read(p).title,
    },
    'workItem.status': {
      description: 'Its status after the change.',
      read: (p) => read(p).status,
    },
    'workItem.priority': {
      description: '`low`, `medium`, `high` or `urgent`.',
      read: (p) => read(p).priority,
    },
    'workItem.parentId': {
      description: 'Its parent work item; missing for top-level work.',
      read: (p) => read(p).parentId,
    },
    'workItem.departmentId': {
      description: 'Its department, if any.',
      read: (p) => read(p).departmentId,
    },
    'workItem.teamId': {
      description: 'Its team, if any.',
      read: (p) => read(p).teamId,
    },
    'workItem.sourceKind': {
      description:
        'Who made it: `person`, `agent`, `automation` or `external`.',
      read: (p) => read(p).source.kind,
    },
  };
}

function knowledgeItemFields<
  P extends SeshatEvents.KnowledgeItemAccepted,
>(): Record<string, FieldSpec<P>> {
  return {
    'item.id': { description: 'The knowledge item.', read: (p) => p.itemId },
    'item.type': {
      description:
        '`document`, `decision`, `fact`, `convention`, `architecture` or `lesson`.',
      read: (p) => p.type,
    },
    'item.status': { description: 'Its status.', read: (p) => p.status },
    'item.version': {
      description: 'Its content version.',
      read: (p) => p.version,
    },
    'item.sourceKind': {
      description:
        'Where it came from: `person`, `task`, `session`, `repository` or `episteme`.',
      read: (p) => p.sourceKind,
    },
  };
}

/** A knowledge item's project: a department's or the organization's fires nothing. */
function knowledgeProject(
  event: DomainEvent<SeshatEvents.KnowledgeItemAccepted>,
): EventProject[] {
  const { projectId } = event.payload;
  return projectId ? [{ projectId, linkId: null }] : [];
}

export const CATALOGUE: readonly CatalogueEntry[] = [
  entry<ErgonEvents.WorkItemCreated>({
    event: 'ergon.work-item.created',
    service: 'ergon',
    eventType: 'work-item.created',
    summary: 'A work item was created in the project.',
    fields: workItemFields((p) => p.workItem),
    projects: envelopeProject,
  }),
  entry<ErgonEvents.WorkItemStatusChanged>({
    event: 'ergon.work-item.status-changed',
    service: 'ergon',
    eventType: 'work-item.status-changed',
    summary: "A work item's status changed.",
    fields: {
      ...workItemFields<ErgonEvents.WorkItemStatusChanged>((p) => p.workItem),
      from: { description: 'The status before.', read: (p) => p.from },
      to: { description: 'The status after.', read: (p) => p.to },
      action: {
        description: "What changed it (the API's `WorkItemAction`).",
        read: (p) => p.action,
      },
    },
    projects: envelopeProject,
  }),
  entry<ErgonEvents.WorkExecutionCompleted>({
    event: 'ergon.work-execution.completed',
    service: 'ergon',
    eventType: 'work-execution.completed',
    summary:
      'A task an agent ran, or a workflow run started, for a work item ended.',
    fields: {
      'workItem.id': {
        description: 'The work item.',
        read: (p) => p.workItemId,
      },
      'execution.executor': {
        description: '`agent` (a task) or `workflow` (a workflow run).',
        read: (p) => p.executor,
      },
      'task.id': {
        description: "Hephaestus's task; null for a workflow run.",
        read: (p) => p.taskId,
      },
      'agent.id': {
        description: 'The agent; null for a workflow run.',
        read: (p) => p.agentId,
      },
      'workflowRun.id': {
        description: 'The workflow run; null for a task.',
        read: (p) => p.workflowRunId,
      },
      'execution.status': {
        description: "The task's status in Hephaestus, or the workflow run's.",
        read: (p) => p.status,
      },
      'execution.failureReason': {
        description: 'Why it failed, if it did.',
        read: (p) => p.failureReason,
      },
      'execution.primaryArtifactId': {
        description: 'Its primary artifact, if it succeeded.',
        read: (p) => p.primaryArtifactId,
      },
    },
    projects: envelopeProject,
  }),
  entry<ProxenosEvents.GitPushed>({
    event: 'proxenos.git.pushed',
    service: 'proxenos',
    eventType: 'git.pushed',
    summary: "Commits were pushed to a linked repository's default branch.",
    fields: {
      repository: {
        description: 'The repository, `owner/name`.',
        read: (p) => p.repository,
      },
      branch: { description: 'The default branch.', read: (p) => p.branch },
      before: { description: 'The commit before.', read: (p) => p.before },
      after: { description: 'The commit after.', read: (p) => p.after },
      fromAetherOs: {
        description: "`true` when Aether-os's own bot pushed.",
        read: (p) => p.fromAetherOs,
      },
    },
    byAetherOs: (p) => p.fromAetherOs,
    // Every project the repository is linked to, each with its link.
    projects: (event) =>
      event.payload.links.map(({ projectId, linkId }) => ({
        projectId,
        linkId,
      })),
  }),
  entry<ProxenosEvents.GitPullRequestUpdated>({
    event: 'proxenos.git.pull-request.updated',
    service: 'proxenos',
    eventType: 'git.pull-request.updated',
    summary:
      'A pull request in a linked repository was opened, updated, merged or closed.',
    fields: {
      repository: {
        description: 'The repository, `owner/name`.',
        read: (p) => p.repository,
      },
      'pullRequest.number': {
        description: 'Its number.',
        read: (p) => p.number,
      },
      'pullRequest.url': { description: 'Its page.', read: (p) => p.url },
      'pullRequest.state': {
        description: '`open`, `closed` or `merged`.',
        read: (p) => p.state,
      },
      'pullRequest.branch': {
        description:
          "Its head branch (`aether/<top-level task ID>` for Aether-os's).",
        read: (p) => p.branch,
      },
      'pullRequest.baseBranch': {
        description: 'The branch it merges into.',
        read: (p) => p.baseBranch,
      },
      'pullRequest.headSha': {
        description: 'Its head commit.',
        read: (p) => p.headSha,
      },
      'pullRequest.mergedAt': {
        description: 'When it was merged; missing unless it was.',
        read: (p) => p.mergedAt,
      },
      fromAetherOs: {
        description: "`true` when Aether-os's own bot made the change.",
        read: (p) => p.fromAetherOs,
      },
    },
    byAetherOs: (p) => p.fromAetherOs,
    projects: (event) =>
      event.payload.links.map(({ projectId, linkId }) => ({
        projectId,
        linkId,
      })),
  }),
  entry<SeshatEvents.KnowledgeItemProposed>({
    event: 'seshat.knowledge-item.proposed',
    service: 'seshat',
    eventType: 'knowledge-item.proposed',
    summary:
      'Knowledge was proposed for the project (by an agent or a meeting).',
    fields: knowledgeItemFields(),
    projects: knowledgeProject,
  }),
  entry<SeshatEvents.KnowledgeItemAccepted>({
    event: 'seshat.knowledge-item.accepted',
    service: 'seshat',
    eventType: 'knowledge-item.accepted',
    summary: "Knowledge was accepted into the project's.",
    fields: knowledgeItemFields(),
    projects: knowledgeProject,
  }),
  entry<HephaestusEvents.TaskAwaitingReview>({
    event: 'hephaestus.task.awaiting-review',
    service: 'hephaestus',
    eventType: 'task.awaiting-review',
    summary: "A task's drafts wait for review.",
    fields: {
      'task.id': { description: 'The task.', read: (p) => p.taskId },
      'task.topLevelId': {
        description: 'Its top-level task.',
        read: (p) => p.topLevelTaskId,
      },
      'review.round': {
        description: '1 for the first review, plus one per revision.',
        read: (p) => p.round,
      },
    },
    projects: envelopeProject,
  }),
  entry<HephaestusEvents.ArtifactStatusChanged>({
    event: 'hephaestus.artifact.status-changed',
    service: 'hephaestus',
    eventType: 'artifact.status-changed',
    summary:
      "An artifact's status changed (approved, rejected, changes requested).",
    fields: {
      'artifact.id': {
        description: 'The artifact.',
        read: (p) => p.artifactId,
      },
      'task.id': { description: 'Its task.', read: (p) => p.taskId },
      from: { description: 'The status before.', read: (p) => p.from },
      to: { description: 'The status after.', read: (p) => p.to },
    },
    projects: envelopeProject,
  }),
  entry<KriterionEvents.EvaluationCompleted>({
    event: 'kriterion.evaluation.completed',
    service: 'kriterion',
    eventType: 'evaluation.completed',
    summary: 'An offline evaluation of an agent version finished.',
    fields: {
      'evaluation.id': {
        description: 'The evaluation.',
        read: (p) => p.evaluationId,
      },
      'suite.id': { description: 'Its suite.', read: (p) => p.suiteId },
      'agent.id': { description: 'The agent.', read: (p) => p.agentId },
      'agentVersion.id': {
        description: 'The agent version evaluated.',
        read: (p) => p.agentVersionId,
      },
      'summary.passRate': {
        description:
          'The share of cases that passed, 0 to 1; missing when none finished.',
        read: (p) => p.summary.passRate,
      },
      'summary.results': {
        description: 'How many results it had.',
        read: (p) => p.summary.results,
      },
      'summary.failed': {
        description: 'How many failed.',
        read: (p) => p.summary.failed,
      },
    },
    projects: envelopeProject,
  }),
  entry<KriterionEvents.SkillOpportunityDetected>({
    event: 'kriterion.skill-opportunity.detected',
    service: 'kriterion',
    eventType: 'skill-opportunity.detected',
    summary:
      "An agent's work from one template goes well, mostly without a skill: one could be learned from it (in the project most of the tasks are in).",
    fields: {
      'agent.id': { description: 'The agent.', read: (p) => p.agentId },
      'taskTemplate.id': {
        description: 'The task template.',
        read: (p) => p.taskTemplateId,
      },
      outcomes: {
        description: 'How many of its tasks went well in four weeks.',
        read: (p) => p.outcomes,
      },
      withoutSkill: {
        description: 'How many of those read no skill.',
        read: (p) => p.withoutSkill,
      },
    },
    projects: (event) => [{ projectId: event.payload.projectId, linkId: null }],
  }),
  entry<KriterionEvents.SkillVersionStruggling>({
    event: 'kriterion.skill-version.struggling',
    service: 'kriterion',
    eventType: 'skill-version.struggling',
    summary:
      'The work a skill version is read in mostly fails its first verification round (in the project most of those tasks are in).',
    fields: {
      'skill.name': { description: 'The skill.', read: (p) => p.skillName },
      'skill.version': {
        description: 'Its version.',
        read: (p) => p.skillVersion,
      },
      'agent.id': {
        description: 'The agent with the most of those failures.',
        read: (p) => p.agentId,
      },
      firstRoundPassRate: {
        description: 'The share that passed their first round, 0 to 1.',
        read: (p) =>
          p.firstRoundPassRate.count > 0
            ? p.firstRoundPassRate.hits / p.firstRoundPassRate.count
            : null,
      },
    },
    projects: (event) => [{ projectId: event.payload.projectId, linkId: null }],
  }),
  entry<AgoraEvents.SkillCandidateProposed>({
    event: 'agora.skill-candidate.proposed',
    service: 'agora',
    eventType: 'skill-candidate.proposed',
    summary:
      "A skill candidate's revision was proposed (in the organization's learning project).",
    fields: {
      ...candidateFields(),
      'skill.name': { description: 'The skill.', read: (p) => p.name },
      'agent.id': { description: 'The target agent.', read: (p) => p.agentId },
      'source.kind': {
        description: "`person`, or `task`: a curator's extraction.",
        read: (p) => p.source.kind,
      },
    },
    projects: envelopeProject,
  }),
  entry<AgoraEvents.SkillCandidateEvaluated>({
    event: 'agora.skill-candidate.evaluated',
    service: 'agora',
    eventType: 'skill-candidate.evaluated',
    summary:
      'A skill candidate is waiting for review: `ready` or `below_bar` (in the learning project).',
    fields: {
      ...candidateFields(),
      'skill.name': { description: 'The skill.', read: (p) => p.name },
      'agent.id': { description: 'The target agent.', read: (p) => p.agentId },
      status: {
        description: '`ready` or `below_bar`.',
        read: (p) => p.status,
      },
      evaluation: {
        description: '`evaluated` or `not_evaluated`.',
        read: (p) => p.evaluation,
      },
      meetsBar: {
        description: 'Whether it met the bar; missing when not evaluated.',
        read: (p) => p.meetsBar,
      },
    },
    projects: envelopeProject,
  }),
  entry<AgoraEvents.SkillCandidateApproved>({
    event: 'agora.skill-candidate.approved',
    service: 'agora',
    eventType: 'skill-candidate.approved',
    summary:
      'A skill candidate was approved: a skill version published, agent versions drafted (in the learning project).',
    fields: {
      ...candidateFields(),
      'skill.id': { description: 'The skill.', read: (p) => p.skillId },
      'skill.version': {
        description: 'The version published.',
        read: (p) => p.skillVersion,
      },
    },
    projects: envelopeProject,
  }),
  entry<AgoraEvents.SkillCandidateRejected>({
    event: 'agora.skill-candidate.rejected',
    service: 'agora',
    eventType: 'skill-candidate.rejected',
    summary: 'A skill candidate was rejected (in the learning project).',
    fields: candidateFields(),
    projects: envelopeProject,
  }),
  entry<AgoraEvents.SkillCandidateChangesRequested>({
    event: 'agora.skill-candidate.changes-requested',
    service: 'agora',
    eventType: 'skill-candidate.changes-requested',
    summary:
      'Changes were requested to a skill candidate (in the learning project).',
    fields: candidateFields(),
    projects: envelopeProject,
  }),
  entry<AgoraEvents.SkillCandidateWithdrawn>({
    event: 'agora.skill-candidate.withdrawn',
    service: 'agora',
    eventType: 'skill-candidate.withdrawn',
    summary: 'A skill candidate was withdrawn (in the learning project).',
    fields: candidateFields(),
    projects: envelopeProject,
  }),
  entry<SynaxisEvents.MeetingChanged>({
    event: 'synaxis.meeting.ended',
    service: 'synaxis',
    eventType: 'meeting.ended',
    summary: "A project's meeting ended (never its title: people write it).",
    fields: {
      'meeting.id': { description: 'The meeting.', read: (p) => p.meetingId },
      'meeting.retention': {
        description: 'What may be kept of it: transcript, audio or video.',
        read: (p) => p.retention,
      },
      'meeting.participants': {
        description: 'How many took part.',
        read: (p) => p.participants,
      },
    },
    projects: envelopeProject,
  }),
  entry<SynaxisEvents.TranscriptFinalized>({
    event: 'synaxis.transcript.finalized',
    service: 'synaxis',
    eventType: 'transcript.finalized',
    summary:
      "A project meeting's final transcript is kept: knowledge can be extracted from it (what was said is untrusted).",
    fields: {
      'meeting.id': { description: 'The meeting.', read: (p) => p.meetingId },
      'transcript.id': {
        description: 'The transcript.',
        read: (p) => p.transcriptId,
      },
      'transcript.medium': {
        description:
          'What it came from: external_call (a notes bot) or aether_text (a conversation with agents).',
        read: (p) => p.medium,
      },
      'transcript.language': {
        description: 'Its language (BCP 47), when known.',
        read: (p) => p.language,
      },
      'transcript.segments': {
        description: 'How many segments it has.',
        read: (p) => p.segments,
      },
      'transcript.speakersMapped': {
        description:
          "How many of its speakers are mapped to the meeting's participants.",
        read: (p) => p.speakersMapped,
      },
      councilTookPart: {
        description:
          'Whether a council took part (its rounds, decisions and syntheses are in its session, not to be extracted again).',
        read: (p) => p.councilTookPart,
      },
    },
    projects: envelopeProject,
  }),
  entry<SynaxisEvents.BotFailed>({
    event: 'synaxis.bot.failed',
    service: 'synaxis',
    eventType: 'bot.failed',
    summary:
      "A project meeting's notes bot failed (not let in, refused, timed out).",
    fields: {
      'meeting.id': { description: 'The meeting.', read: (p) => p.meetingId },
      'bot.id': { description: 'The bot.', read: (p) => p.botId },
      'bot.failureReason': {
        description:
          'Why: not_admitted, meeting_not_found, provider_refused, provider_unavailable, timeout or removed.',
        read: (p) => p.failureReason,
      },
    },
    projects: envelopeProject,
  }),
];

/** What every skill candidate event says: the candidate and its revision. */
function candidateFields<
  P extends { candidateId: string; revision: number },
>(): Record<string, FieldSpec<P>> {
  return {
    'candidate.id': {
      description: 'The skill candidate.',
      read: (p) => p.candidateId,
    },
    revision: { description: 'Its revision.', read: (p) => p.revision },
  };
}

const BY_NAME = new Map(CATALOGUE.map((entry) => [entry.event, entry]));

/** The catalogue's entry for an event trigger's `event`; undefined if not listed. */
export function catalogueEntry(event: string): CatalogueEntry | undefined {
  return BY_NAME.get(event);
}

/** The names of an entry's fields. */
export function fieldNamesOf(entry: CatalogueEntry): string[] {
  return Object.keys(entry.fields);
}

/** Every field any catalogue event has (a workflow's `trigger.*`). */
export const CATALOGUE_FIELDS: readonly string[] = [
  ...new Set(CATALOGUE.flatMap(fieldNamesOf)),
];

/**
 * An event's fields as text: numbers and booleans written out, null and
 * missing values left out (empty in texts, missing in conditions).
 */
export function catalogueFieldsOf(
  entry: CatalogueEntry,
  payload: unknown,
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [name, spec] of Object.entries(entry.fields)) {
    const value = spec.read(payload);
    if (value !== null && value !== undefined) fields[name] = String(value);
  }
  return fields;
}

/** The event types to bind, per publishing service (`EventsModule`'s subscriptions). */
export function catalogueSubscriptions(): Record<string, string[]> {
  const byService: Record<string, string[]> = {};
  for (const entry of CATALOGUE) {
    (byService[entry.service] ??= []).push(entry.eventType);
  }
  return byService;
}
