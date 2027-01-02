// This file is generated from hephaestus.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `artifact.created`.
 */
export interface ArtifactCreated {
  artifactId: string;
  taskId: string;
  executionId: string;
  /**
   * An open set: `text`, `json`, `verification`, `pull_request`, `file`, `task_plan` so far.
   */
  kind: string;
  status:
    | 'pending'
    | 'draft'
    | 'final'
    | 'rejected'
    | 'changes_requested'
    | 'partial';
  primary: boolean;
}

/**
 * Payload of `artifact.delivery-changed`.
 */
export interface ArtifactDeliveryChanged {
  artifactId: string;
  taskId: string;
  kind: 'pull_request';
  /**
   * `closed`: closed without being merged.
   */
  state: 'open' | 'merged' | 'closed';
}

/**
 * Payload of `artifact.status-changed`.
 */
export interface ArtifactStatusChanged {
  artifactId: string;
  taskId: string;
  from:
    | 'pending'
    | 'draft'
    | 'final'
    | 'rejected'
    | 'changes_requested'
    | 'partial';
  to:
    | 'pending'
    | 'draft'
    | 'final'
    | 'rejected'
    | 'changes_requested'
    | 'partial';
  revisionOf: string | null;
}

/**
 * Payload of `council-plan.proposed`.
 */
export interface CouncilPlanProposed {
  sessionId: string;
  councilId: string;
  councilVersionId: string;
  planId: string;
  number: number;
  title: string;
  /**
   * How many tasks it would make.
   */
  entries: number;
  /**
   * The person who reviews it (the session's).
   */
  startedBy: string;
}

/**
 * Payload of `deliberation-round.concluded`.
 */
export interface DeliberationRoundConcluded {
  sessionId: string;
  councilId: string;
  councilVersionId: string;
  roundId: string;
  number: number;
  question: string;
  /**
   * The members who answered, in order (agent IDs).
   */
  participants: string[];
  /**
   * The facilitator's conclusion; null for a round the next one closed without one.
   */
  conclusion: string | null;
}

/**
 * Payload of `session.ended`.
 */
export interface SessionEnded {
  sessionId: string;
  agentId: string;
  agentVersionId: string;
  startedBy: string;
  reason: 'closed' | 'idle';
  meetingId?: string;
}

/**
 * Payload of `session.started`.
 */
export interface SessionStarted {
  sessionId: string;
  agentId: string;
  agentVersionId: string;
  councilId: string | null;
  councilVersionId: string | null;
  startedBy: string;
  meetingId?: string;
}

/**
 * Payload of `skill-candidate.submitted`.
 */
export interface SkillCandidateSubmitted {
  submissionId: string;
  taskId: string;
  executionId: string;
  agentId: string;
  /**
   * The skill: an existing one's name to improve it, or a new one's (its SKILL.md names it).
   */
  skillName: string;
  /**
   * The candidate this is the next revision of, when the curator revises one a reviewer sent back; null for a new candidate.
   */
  candidateId: string | null;
  rationale: string;
  files: {
    path: string;
    content: string;
  }[];
  /**
   * The task's service account.
   */
  submittedBy: string;
}

/**
 * Payload of `task.agent-reviewed`.
 */
export interface TaskAgentReviewed {
  taskId: string;
  executionId: string;
  agentVersionId: string;
  reviewerAgentId: string;
  reviewerAgentVersionId: string;
  round: number;
  outcome: 'passed' | 'changes_requested' | 'not_reviewed';
  sentBack: boolean;
  /**
   * How many blocking findings.
   */
  blocking: number;
  /**
   * How many notes.
   */
  notes: number;
}

/**
 * Payload of `task.awaiting-review`.
 */
export interface TaskAwaitingReview {
  taskId: string;
  topLevelTaskId: string;
  requestedBy: string;
  draftArtifactIds: string[];
  /**
   * 1 for the first review, plus one per revision.
   */
  round: number;
}

/**
 * Payload of `task.cancel`.
 */
export interface TaskCancel {
  taskId: string;
  /**
   * Why, for the logs (e.g. `evaluation cancelled`).
   */
  reason?: string;
}

/**
 * Payload of `task.cancelled`.
 */
export interface TaskCancelled {
  taskId: string;
  topLevelTaskId: string;
  /**
   * The `sub` of whoever cancelled it (the task itself or an ancestor); null when the system did.
   */
  cancelledBy: string | null;
}

/**
 * Payload of `task.create`.
 */
export interface TaskCreate {
  /**
   * The Kairos automation that sent it, echoed in `task.create-rejected`.
   */
  automationId?: string | null;
  /**
   * A `CreateTaskRequest` of `hephaestus.openapi.yaml` (title,
   * description (or `instructions`), agentId, serviceAccountId, and
   * the optional fields), validated against that schema. Not repeated here: the
   * HTTP API's schema is the one definition. Its `onBehalfOf` (the person
   * the sender asks on behalf of; Kairos: the automation's creator) is
   * accepted here, the sender being a platform service.
   *
   */
  task?: {};
  /**
   * A task from a template: `templateId` (UUID) plus a
   * `CreateTaskFromTemplateRequest` of `hephaestus.openapi.yaml`
   * (serviceAccountId, version, inputs, and the optional fields),
   * validated against that schema.
   *
   */
  template?: {};
  /**
   * A task from a predefined plan: a `CreatePlannedTaskRequest` of
   * `hephaestus.openapi.yaml` (`task` and `plan`), validated against
   * that schema, as `POST …/planned-tasks` takes it (Kairos's
   * automation templates).
   *
   */
  planned?: {};
}

/**
 * Payload of `task.create-rejected`.
 */
export interface TaskCreateRejected {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  /**
   * The problem's code, as the HTTP API would give it (`VALIDATION_FAILED`, `AGENT_NOT_PUBLISHED`, `PROJECT_ARCHIVED`, `NOT_FOUND`, …).
   */
  code: string;
  message: string;
}

/**
 * Payload of `task.created`.
 */
export interface TaskCreated {
  /**
   * The tasks it learns from (a skill curator's `evidence`); empty for other tasks.
   */
  evidenceTaskIds: string[];
  taskId: string;
  parentTaskId: string | null;
  topLevelTaskId: string;
  agentId: string;
  agentVersionId: string;
  serviceAccountId: string;
  requestedBy: string;
  idempotencyKey: string;
  status:
    | 'blocked'
    | 'queued'
    | 'provisioning'
    | 'running'
    | 'verifying'
    | 'awaiting_review'
    | 'waiting'
    | 'paused'
    | 'delivering'
    | 'succeeded'
    | 'failed'
    | 'cancelled';
  taskTemplateId: string | null;
  taskTemplateVersion: number | null;
  /**
   * The Ergon work item it's done for (`TaskWorkContext` of the HTTP API), so Ergon can link the work to its tasks; null for other tasks.
   */
  workContext: null | {
    workItemId: string;
    organizationId: string;
    agentId: string;
    departmentId: string | null;
    teamId: string | null;
  };
}

/**
 * Payload of `task.failed`.
 */
export interface TaskFailed {
  taskId: string;
  topLevelTaskId: string;
  agentId: string;
  requestedBy: string;
  failureReason:
    | 'agent_failed'
    | 'verification_failed'
    | 'rejected'
    | 'timeout'
    | 'budget_exceeded'
    | 'infrastructure'
    | 'subtask_failed'
    | 'access_denied'
    | 'policy_denied'
    | 'scaffold_failed';
}

/**
 * Payload of `task.feedback-recorded`.
 */
export interface TaskFeedbackRecorded {
  feedbackId: string;
  taskId: string;
  agentVersionId: string;
  rating: 'good' | 'bad';
  /**
   * The person's rating before this one; null for a first rating.
   */
  previousRating: ('good' | 'bad') | null;
}

/**
 * Payload of `task.feedback-withdrawn`.
 */
export interface TaskFeedbackWithdrawn {
  feedbackId: string;
  taskId: string;
  agentVersionId: string;
  /**
   * The rating withdrawn.
   */
  rating: 'good' | 'bad';
}

/**
 * Payload of `task.outcome-announced`.
 */
export interface TaskOutcomeAnnounced {
  taskId: string;
  topLevelTaskId: string;
  parentTaskId: string | null;
  agentId: string;
  agentVersionId: string;
  taskTemplateId: string | null;
  taskTemplateVersion: number | null;
  requestedBy: string;
  createdAt: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  failureReason:
    | (
        | 'agent_failed'
        | 'verification_failed'
        | 'rejected'
        | 'timeout'
        | 'budget_exceeded'
        | 'infrastructure'
        | 'subtask_failed'
        | 'access_denied'
        | 'policy_denied'
        | 'scaffold_failed'
      )
    | null;
  /**
   * When it reached its final status (its latest end, for a retried task).
   */
  finishedAt: string;
  verification: {
    /**
     * Every verification round of every execution.
     */
    rounds: number;
    /**
     * Whether the earliest round passed (no check failed); null without a round.
     */
    firstRoundPassed: boolean | null;
    /**
     * Whether any round checked anything.
     */
    checked: boolean;
  };
  agentReviews: {
    /**
     * The reviewing agent's reviews, `not_reviewed` left out.
     */
    rounds: number;
    /**
     * Their blocking findings.
     */
    blocking: number;
  };
  /**
   * People's decisions on the task's drafts.
   */
  decisions: {
    approvals: number;
    rejections: number;
    changesRequested: number;
  };
  /**
   * The latest state of the task's latest opened pull request; null without one.
   */
  pullRequest: null | {
    state: 'open' | 'merged' | 'closed';
    changedAt: string;
  };
  /**
   * People's ratings now (one per person).
   */
  feedback: {
    good: number;
    bad: number;
  };
  executions: number;
  pausedSeconds: number;
  reviewWaitSeconds: number;
  /**
   * The pinned skill versions the agent read (Mastra's `skill` and `skill_read` tools), each once.
   */
  skills: {
    /**
     * The skill's name, as the agent version pins it.
     */
    name: string;
    /**
     * The pinned version (semver).
     */
    version: string;
  }[];
  /**
   * The knowledge the agent used (the task page's knowledge used, each item once, at its latest version), and what was pinned on the task (`use` `pinned`).
   *
   * @maxItems 500
   */
  knowledge: {
    source: 'seshat' | 'episteme';
    refId: string;
    version: number | null;
    use: 'pinned' | 'found' | 'read';
  }[];
}

/**
 * Payload of `task.outcome-recorded`.
 */
export interface TaskOutcomeRecorded {
  taskId: string;
  agentVersionId: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  /**
   * How many times the agent ran (verification rounds, revisions and retries included).
   */
  executions: number;
  /**
   * Time spent paused on a budget.
   */
  pausedSeconds: number;
  /**
   * Time spent waiting for a person's review.
   */
  reviewWaitSeconds: number;
  /**
   * The pinned skill versions the agent read (Mastra's `skill` and `skill_read` tools), each once.
   */
  skills: {
    /**
     * The skill's name, as the agent version pins it.
     */
    name: string;
    /**
     * The pinned version (semver).
     */
    version: string;
  }[];
  /**
   * The knowledge the agent used (the task page's knowledge used, each item once, at its latest version), and what was pinned on the task (`use` `pinned`).
   *
   * @maxItems 500
   */
  knowledge: {
    source: 'seshat' | 'episteme';
    refId: string;
    version: number | null;
    use: 'pinned' | 'found' | 'read';
  }[];
}

/**
 * Payload of `task.paused`.
 */
export interface TaskPaused {
  taskId: string;
  topLevelTaskId: string;
  agentId: string;
  requestedBy: string;
  scope: 'organization' | 'project' | 'agent' | 'task_tree';
}

/**
 * Payload of `task.resumed`.
 */
export interface TaskResumed {
  taskId: string;
  topLevelTaskId: string;
}

/**
 * Payload of `task.status-changed`.
 */
export interface TaskStatusChanged {
  taskId: string;
  from:
    | 'blocked'
    | 'queued'
    | 'provisioning'
    | 'running'
    | 'verifying'
    | 'awaiting_review'
    | 'waiting'
    | 'paused'
    | 'delivering'
    | 'succeeded'
    | 'failed'
    | 'cancelled';
  to:
    | 'blocked'
    | 'queued'
    | 'provisioning'
    | 'running'
    | 'verifying'
    | 'awaiting_review'
    | 'waiting'
    | 'paused'
    | 'delivering'
    | 'succeeded'
    | 'failed'
    | 'cancelled';
  /**
   * Why, when there is one (a failure reason, `retry`, `cancelled-with-parent`, `dependencies-met`).
   */
  reason: string | null;
}

/**
 * Payload of `task.succeeded`.
 */
export interface TaskSucceeded {
  taskId: string;
  topLevelTaskId: string;
  agentId: string;
  requestedBy: string;
  primaryArtifactId: string;
  /**
   * Every `final` artifact of the task, the primary one included.
   */
  artifactIds: string[];
  /**
   * The person (their Pistis `sub`) who approved the primary artifact; null when it needed no approval.
   */
  approvedBy: string | null;
}

/**
 * Payload of `task.verified`.
 */
export interface TaskVerified {
  taskId: string;
  executionId: string;
  agentVersionId: string;
  round: number;
  /**
   * No criterion failed (manual ones are left to the reviewer).
   */
  passed: boolean;
  results: {
    key: string;
    outcome: 'passed' | 'failed' | 'manual';
  }[];
}

/** Every Hephaestus event type, mapped to its payload. */
export interface HephaestusEventPayloads {
  'artifact.created': ArtifactCreated;
  'artifact.delivery-changed': ArtifactDeliveryChanged;
  'artifact.status-changed': ArtifactStatusChanged;
  'council-plan.proposed': CouncilPlanProposed;
  'deliberation-round.concluded': DeliberationRoundConcluded;
  'session.ended': SessionEnded;
  'session.started': SessionStarted;
  'skill-candidate.submitted': SkillCandidateSubmitted;
  'task.agent-reviewed': TaskAgentReviewed;
  'task.awaiting-review': TaskAwaitingReview;
  'task.cancelled': TaskCancelled;
  'task.create-rejected': TaskCreateRejected;
  'task.created': TaskCreated;
  'task.failed': TaskFailed;
  'task.feedback-recorded': TaskFeedbackRecorded;
  'task.feedback-withdrawn': TaskFeedbackWithdrawn;
  'task.outcome-announced': TaskOutcomeAnnounced;
  'task.outcome-recorded': TaskOutcomeRecorded;
  'task.paused': TaskPaused;
  'task.resumed': TaskResumed;
  'task.status-changed': TaskStatusChanged;
  'task.succeeded': TaskSucceeded;
  'task.verified': TaskVerified;
}

export type HephaestusEventType = keyof HephaestusEventPayloads;

/** Every Hephaestus event type in the spec. */
export const HEPHAESTUS_EVENT_TYPES = [
  'artifact.created',
  'artifact.delivery-changed',
  'artifact.status-changed',
  'council-plan.proposed',
  'deliberation-round.concluded',
  'session.ended',
  'session.started',
  'skill-candidate.submitted',
  'task.agent-reviewed',
  'task.awaiting-review',
  'task.cancelled',
  'task.create-rejected',
  'task.created',
  'task.failed',
  'task.feedback-recorded',
  'task.feedback-withdrawn',
  'task.outcome-announced',
  'task.outcome-recorded',
  'task.paused',
  'task.resumed',
  'task.status-changed',
  'task.succeeded',
  'task.verified',
] as const satisfies readonly HephaestusEventType[];

/** Every command Hephaestus accepts, mapped to its payload. */
export interface HephaestusCommandPayloads {
  'task.cancel': TaskCancel;
  'task.create': TaskCreate;
}

export type HephaestusCommandType = keyof HephaestusCommandPayloads;

/** Every command Hephaestus accepts (on `hephaestus.commands`). */
export const HEPHAESTUS_COMMAND_TYPES = [
  'task.cancel',
  'task.create',
] as const satisfies readonly HephaestusCommandType[];
