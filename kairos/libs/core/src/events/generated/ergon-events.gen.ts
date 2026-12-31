// This file is generated from ergon.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `work-artifact.linked`.
 */
export interface WorkArtifactLinked {
  linkId: string;
  workItemId: string;
  role: 'input' | 'output' | 'reference' | 'evidence' | 'deliverable';
  artifactId: string;
  kind: 'file' | 'pull_request' | 'knowledge_item' | 'task_artifact' | 'link';
  title: string;
}

/**
 * Payload of `work-artifact.unlinked`.
 */
export interface WorkArtifactUnlinked {
  linkId: string;
  workItemId: string;
  role: 'input' | 'output' | 'reference' | 'evidence' | 'deliverable';
  artifactId: string;
  kind: 'file' | 'pull_request' | 'knowledge_item' | 'task_artifact' | 'link';
  title: string;
}

/**
 * Payload of `work-assignment.changed`.
 */
export interface WorkAssignmentChanged {
  change: 'started' | 'ended';
  assignmentId: string;
  workItemId: string;
  workItemTitle: string;
  assignee: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    versionId: string | null;
  };
  role: 'responsible' | 'contributor' | 'reviewer' | 'observer';
  /**
   * Why it started, or why it ended (`Person deleted`, `Team archived`, `Agent archived` and `Council archived` when Ergon ended it, with a null actor).
   */
  reason: string | null;
  /**
   * The `eventId` of the `work-item.assign` command that started it (Kairos's workflow step run), when a command did; absent otherwise.
   */
  commandId?: string;
}

/**
 * Payload of `work-comment.created`.
 */
export interface WorkCommentCreated {
  commentId: string;
  workItemId: string;
  workItemTitle: string;
  /**
   * The author's Pistis `sub` (the envelope's `actor` is who made the change).
   */
  authorSub: string;
}

/**
 * Payload of `work-comment.deleted`.
 */
export interface WorkCommentDeleted {
  commentId: string;
  workItemId: string;
  workItemTitle: string;
  /**
   * The author's Pistis `sub` (the envelope's `actor` is who made the change).
   */
  authorSub: string;
}

/**
 * Payload of `work-comment.updated`.
 */
export interface WorkCommentUpdated {
  commentId: string;
  workItemId: string;
  workItemTitle: string;
  /**
   * The author's Pistis `sub` (the envelope's `actor` is who made the change).
   */
  authorSub: string;
}

/**
 * Payload of `work-dependency.created`.
 */
export interface WorkDependencyCreated {
  dependencyId: string;
  kind: 'blocks' | 'relates_to';
  fromWorkItemId: string;
  toWorkItemId: string;
}

/**
 * Payload of `work-dependency.removed`.
 */
export interface WorkDependencyRemoved {
  dependencyId: string;
  kind: 'blocks' | 'relates_to';
  fromWorkItemId: string;
  toWorkItemId: string;
}

/**
 * Payload of `work-execution.completed`.
 */
export interface WorkExecutionCompleted {
  executionId: string;
  workItemId: string;
  /**
   * A Hephaestus task (`agent`) or a Kairos workflow run (`workflow`).
   */
  executor: 'agent' | 'workflow';
  /**
   * Hephaestus's task; null for a workflow run.
   */
  taskId: string | null;
  agentId: string | null;
  /**
   * Kairos's workflow run; null for a task.
   */
  workflowRunId: string | null;
  workflowId: string | null;
  /**
   * The task's status in Hephaestus, or the workflow run's in Kairos.
   */
  status: string;
  failureReason: string | null;
  primaryArtifactId: string | null;
}

/**
 * Payload of `work-execution.started`.
 */
export interface WorkExecutionStarted {
  executionId: string;
  workItemId: string;
  /**
   * A Hephaestus task (`agent`) or a Kairos workflow run (`workflow`).
   */
  executor: 'agent' | 'workflow';
  /**
   * Hephaestus's task; null for a workflow run.
   */
  taskId: string | null;
  agentId: string | null;
  /**
   * Kairos's workflow run; null for a task.
   */
  workflowRunId: string | null;
  workflowId: string | null;
  /**
   * The task's status in Hephaestus, or the workflow run's in Kairos.
   */
  status: string;
  failureReason: string | null;
  primaryArtifactId: string | null;
}

/**
 * Payload of `work-handoff.requested`.
 */
export interface WorkHandoffRequested {
  handoffId: string;
  workItemId: string;
  workItemTitle: string;
  kind: 'review' | 'delegation' | 'assistance' | 'takeover';
  /**
   * Who was responsible when it was asked.
   */
  from: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    versionId: string | null;
  } | null;
  to: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    versionId: string | null;
  };
  reason: string;
  status: 'requested' | 'accepted' | 'declined' | 'cancelled';
  /**
   * The assignment accepting it made or kept; null otherwise.
   */
  assignmentId: string | null;
}

/**
 * Payload of `work-handoff.resolved`.
 */
export interface WorkHandoffResolved {
  handoffId: string;
  workItemId: string;
  workItemTitle: string;
  kind: 'review' | 'delegation' | 'assistance' | 'takeover';
  /**
   * Who was responsible when it was asked.
   */
  from: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    versionId: string | null;
  } | null;
  to: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    versionId: string | null;
  };
  reason: string;
  status: 'requested' | 'accepted' | 'declined' | 'cancelled';
  /**
   * The assignment accepting it made or kept; null otherwise.
   */
  assignmentId: string | null;
}

/**
 * Payload of `work-item.assign`.
 */
export interface WorkItemAssign {
  /**
   * The Kairos automation that sent it, echoed in the answer.
   */
  automationId?: string | null;
  workItemId: string;
  assignee: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    /**
     * An agent's version, for an agent only.
     */
    versionId?: string | null;
  };
  role: 'responsible' | 'contributor' | 'reviewer' | 'observer';
  reason?: string | null;
}

/**
 * Payload of `work-item.assign-completed`.
 */
export interface WorkItemAssignCompleted {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  workItemId: string;
  assignmentId: string;
  assignee: {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
    /**
     * An agent's version, for an agent only.
     */
    versionId?: string | null;
  };
  role: 'responsible' | 'contributor' | 'reviewer' | 'observer';
  /**
   * False when the assignee already held the role.
   */
  changed: boolean;
}

/**
 * Payload of `work-item.assign-rejected`.
 */
export interface WorkItemAssignRejected {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  workItemId: string | null;
  /**
   * The problem's code, as the HTTP API would give it (`VALIDATION_FAILED`, `NOT_FOUND`, `UNKNOWN_ASSIGNEE`, `AGENT_ARCHIVED`, `TEAM_ARCHIVED`, `COUNCIL_ARCHIVED`, `WORK_ITEM_CLOSED`, `PROJECT_ARCHIVED`, …).
   */
  code: string;
  message: string;
}

/**
 * Payload of `work-item.create`.
 */
export interface WorkItemCreate {
  /**
   * The Kairos automation that sent it, echoed in `work-item.create-rejected`.
   */
  automationId?: string | null;
  /**
   * A `WorkItemRequest` of `ergon.openapi.yaml`, validated against
   * that schema. Not repeated here: the HTTP API's schema is the one
   * definition.
   *
   */
  workItem: {};
}

/**
 * Payload of `work-item.create-rejected`.
 */
export interface WorkItemCreateRejected {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  /**
   * The problem's code, as the HTTP API would give it (`VALIDATION_FAILED`, `PROJECT_ARCHIVED`, `WORK_ITEM_CLOSED`, `NOT_FOUND`, …).
   */
  code: string;
  message: string;
}

/**
 * Payload of `work-item.created`.
 */
export interface WorkItemCreated {
  /**
   * The work item as it is after the change (its text fields left out).
   */
  workItem: {
    id: string;
    parentId: string | null;
    departmentId: string | null;
    teamId: string | null;
    /**
     * The API's `WorkItemType`.
     */
    type: string;
    title: string;
    status:
      'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
    priority: 'low' | 'medium' | 'high' | 'urgent';
    needsReview: boolean;
    dueAt: string | null;
    source: {
      kind: 'person' | 'agent' | 'automation' | 'external';
      reference: string | null;
    };
  };
  /**
   * The `work-item.create` command's `eventId`, when a command created it.
   */
  idempotencyKey?: string;
}

/**
 * Payload of `work-item.status-changed`.
 */
export interface WorkItemStatusChanged {
  /**
   * The work item as it is after the change (its text fields left out).
   */
  workItem: {
    id: string;
    parentId: string | null;
    departmentId: string | null;
    teamId: string | null;
    /**
     * The API's `WorkItemType`.
     */
    type: string;
    title: string;
    status:
      'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
    priority: 'low' | 'medium' | 'high' | 'urgent';
    needsReview: boolean;
    dueAt: string | null;
    source: {
      kind: 'person' | 'agent' | 'automation' | 'external';
      reference: string | null;
    };
  };
  from: 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
  to: 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
  /**
   * The API's `WorkItemAction`.
   */
  action: string;
  reason: string | null;
}

/**
 * Payload of `work-item.transition`.
 */
export interface WorkItemTransition {
  /**
   * The Kairos automation that sent it, echoed in the answer.
   */
  automationId?: string | null;
  workItemId: string;
  /**
   * A `WorkItemAction` of `ergon.openapi.yaml`.
   */
  action:
    | 'plan'
    | 'defer'
    | 'start'
    | 'stop'
    | 'submit'
    | 'request_changes'
    | 'approve'
    | 'complete'
    | 'cancel'
    | 'reopen';
  reason?: string | null;
}

/**
 * Payload of `work-item.transition-completed`.
 */
export interface WorkItemTransitionCompleted {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  workItemId: string;
  action: string;
  /**
   * The status before.
   */
  from: string;
  /**
   * The status now.
   */
  to: string;
  /**
   * False when the work item was already where the action leads.
   */
  changed: boolean;
}

/**
 * Payload of `work-item.transition-rejected`.
 */
export interface WorkItemTransitionRejected {
  /**
   * The command's `eventId`.
   */
  idempotencyKey: string;
  automationId: string | null;
  workItemId: string | null;
  /**
   * The problem's code, as the HTTP API would give it (`VALIDATION_FAILED`, `NOT_FOUND`, `INVALID_TRANSITION`, `REVIEW_REQUIRED`, `CHILDREN_OPEN`, `PROJECT_ARCHIVED`, …).
   */
  code: string;
  message: string;
}

/**
 * Payload of `work-item.updated`.
 */
export interface WorkItemUpdated {
  /**
   * The work item as it is after the change (its text fields left out).
   */
  workItem: {
    id: string;
    parentId: string | null;
    departmentId: string | null;
    teamId: string | null;
    /**
     * The API's `WorkItemType`.
     */
    type: string;
    title: string;
    status:
      'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
    priority: 'low' | 'medium' | 'high' | 'urgent';
    needsReview: boolean;
    dueAt: string | null;
    source: {
      kind: 'person' | 'agent' | 'automation' | 'external';
      reference: string | null;
    };
  };
  changedFields: string[];
}

/**
 * Payload of `work-queue.created`.
 */
export interface WorkQueueCreated {
  queueId: string;
  projectId: string | null;
  name: string;
  /**
   * Who looks after it (a person or a team), if anyone.
   */
  owner: null | {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
  };
}

/**
 * Payload of `work-queue.deleted`.
 */
export interface WorkQueueDeleted {
  queueId: string;
  projectId: string | null;
  name: string;
  /**
   * Who looks after it (a person or a team), if anyone.
   */
  owner: null | {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
  };
}

/**
 * Payload of `work-queue.updated`.
 */
export interface WorkQueueUpdated {
  queueId: string;
  projectId: string | null;
  name: string;
  /**
   * Who looks after it (a person or a team), if anyone.
   */
  owner: null | {
    kind: 'person' | 'team' | 'agent' | 'council';
    id: string;
  };
}

/**
 * Payload of `work-template.archived`.
 */
export interface WorkTemplateArchived {
  templateId: string;
  /**
   * Null for the organization's.
   */
  projectId: string | null;
  name: string;
  status: 'active' | 'archived';
}

/**
 * Payload of `work-template.created`.
 */
export interface WorkTemplateCreated {
  templateId: string;
  /**
   * Null for the organization's.
   */
  projectId: string | null;
  name: string;
  status: 'active' | 'archived';
}

/**
 * Payload of `work-template.updated`.
 */
export interface WorkTemplateUpdated {
  templateId: string;
  /**
   * Null for the organization's.
   */
  projectId: string | null;
  name: string;
  status: 'active' | 'archived';
}

/** Every Ergon event type, mapped to its payload. */
export interface ErgonEventPayloads {
  'work-artifact.linked': WorkArtifactLinked;
  'work-artifact.unlinked': WorkArtifactUnlinked;
  'work-assignment.changed': WorkAssignmentChanged;
  'work-comment.created': WorkCommentCreated;
  'work-comment.deleted': WorkCommentDeleted;
  'work-comment.updated': WorkCommentUpdated;
  'work-dependency.created': WorkDependencyCreated;
  'work-dependency.removed': WorkDependencyRemoved;
  'work-execution.completed': WorkExecutionCompleted;
  'work-execution.started': WorkExecutionStarted;
  'work-handoff.requested': WorkHandoffRequested;
  'work-handoff.resolved': WorkHandoffResolved;
  'work-item.assign-completed': WorkItemAssignCompleted;
  'work-item.assign-rejected': WorkItemAssignRejected;
  'work-item.create-rejected': WorkItemCreateRejected;
  'work-item.created': WorkItemCreated;
  'work-item.status-changed': WorkItemStatusChanged;
  'work-item.transition-completed': WorkItemTransitionCompleted;
  'work-item.transition-rejected': WorkItemTransitionRejected;
  'work-item.updated': WorkItemUpdated;
  'work-queue.created': WorkQueueCreated;
  'work-queue.deleted': WorkQueueDeleted;
  'work-queue.updated': WorkQueueUpdated;
  'work-template.archived': WorkTemplateArchived;
  'work-template.created': WorkTemplateCreated;
  'work-template.updated': WorkTemplateUpdated;
}

export type ErgonEventType = keyof ErgonEventPayloads;

/** Every Ergon event type in the spec. */
export const ERGON_EVENT_TYPES = [
  'work-artifact.linked',
  'work-artifact.unlinked',
  'work-assignment.changed',
  'work-comment.created',
  'work-comment.deleted',
  'work-comment.updated',
  'work-dependency.created',
  'work-dependency.removed',
  'work-execution.completed',
  'work-execution.started',
  'work-handoff.requested',
  'work-handoff.resolved',
  'work-item.assign-completed',
  'work-item.assign-rejected',
  'work-item.create-rejected',
  'work-item.created',
  'work-item.status-changed',
  'work-item.transition-completed',
  'work-item.transition-rejected',
  'work-item.updated',
  'work-queue.created',
  'work-queue.deleted',
  'work-queue.updated',
  'work-template.archived',
  'work-template.created',
  'work-template.updated',
] as const satisfies readonly ErgonEventType[];

/** Every command Ergon accepts, mapped to its payload. */
export interface ErgonCommandPayloads {
  'work-item.assign': WorkItemAssign;
  'work-item.create': WorkItemCreate;
  'work-item.transition': WorkItemTransition;
}

export type ErgonCommandType = keyof ErgonCommandPayloads;

/** Every command Ergon accepts (on `ergon.commands`). */
export const ERGON_COMMAND_TYPES = [
  'work-item.assign',
  'work-item.create',
  'work-item.transition',
] as const satisfies readonly ErgonCommandType[];
