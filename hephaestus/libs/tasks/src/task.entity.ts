import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@hephaestus/core';
import type { BudgetScope } from '@hephaestus/models';

import type { PinnedKnowledge } from './task-context.js';
import type { TaskFailureReason, TaskStatus } from './task-transitions.js';

/**
 * A unit of work an agent does (docs/tasks.md): a top-level task or, with
 * a parent, a subtask; runs as a service account, with the agent version
 * pinned when it was created.
 */
export type ConcurrencyPolicy = ApiTypes.TaskConcurrency['policy'];

/** A task's work context as stored: the optional owners filled in. */
export type StoredWorkContext = Required<ApiTypes.TaskWorkContext>;

/** `ApiTypes.TaskScaffold`, with its parameters as a plain object for TypeORM. */
export type StoredScaffold = Omit<ApiTypes.TaskScaffold, 'parameters'> & {
  parameters: object;
};

@Entity({ name: 'tasks' })
@Unique('uq_tasks_organization_id_idempotency_key', [
  'organizationId',
  'idempotencyKey',
])
@Check(
  'ck_tasks_status',
  `status IN ('blocked', 'queued', 'provisioning', 'running', 'verifying', 'awaiting_review', 'waiting', 'paused', 'delivering', 'succeeded', 'failed', 'cancelled')`,
)
@Check(
  'ck_tasks_paused_for',
  `paused_for IS NULL OR paused_for IN ('organization', 'project', 'agent', 'task_tree')`,
)
@Check(
  'ck_tasks_concurrency_policy',
  `concurrency_policy IS NULL OR concurrency_policy IN ('queue', 'cancel-previous', 'skip')`,
)
@Check(
  'ck_tasks_failure_reason',
  `failure_reason IS NULL OR failure_reason IN ('agent_failed', 'verification_failed', 'rejected', 'timeout', 'budget_exceeded', 'infrastructure', 'subtask_failed', 'access_denied', 'policy_denied', 'scaffold_failed')`,
)
// Keyset pagination: a project's tasks, newest first.
@Index('ix_tasks_project_id_created_at_id', ['projectId', 'createdAt', 'id'])
// A task's subtasks, and a tree (dependents, cancellation).
@Index('ix_tasks_parent_task_id', ['parentTaskId'])
@Index('ix_tasks_top_level_task_id', ['topLevelTaskId'])
// The queue (TaskQueue) and the concurrency counts.
@Index('ix_tasks_status_organization_id', ['status', 'organizationId'])
// A project's tasks with a concurrency key (docs/tasks.md, Concurrency).
@Index('ix_tasks_project_id_concurrency_key', ['projectId', 'concurrencyKey'], {
  where: 'concurrency_key IS NOT NULL',
})
// A project's tasks in a concurrency group (docs/tasks.md, Concurrency).
@Index(
  'ix_tasks_project_id_concurrency_group',
  ['projectId', 'concurrencyGroup'],
  { where: 'concurrency_group IS NOT NULL' },
)
@Check(
  'ck_tasks_concurrency_limit',
  `(concurrency_group IS NULL) = (concurrency_max_active IS NULL) AND (concurrency_max_active IS NULL OR concurrency_max_active BETWEEN 1 AND 100)`,
)
export class TaskEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid', nullable: true })
  parentTaskId: string | null;

  /** The tree's root; its own ID for a top-level task. */
  @Column({ type: 'uuid' })
  topLevelTaskId: string;

  @Column({ type: 'text' })
  title: string;

  /** Its description (docs/tasks.md): what and why; once called instructions. */
  @Column({ type: 'text' })
  instructions: string;

  /** What must be implemented (docs/tasks.md, Task fields). */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  requirements: ApiTypes.TaskItem[];

  /** The end state, in words. */
  @Column({ type: 'text', nullable: true })
  expectedOutcome: string | null;

  /** Limits on how it's done. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  constraints: ApiTypes.TaskItem[];

  /** What it hands over; each implies an acceptance criterion. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  deliverables: ApiTypes.TaskDeliverable[];

  /**
   * Text from outside (docs/git.md, Untrusted input), named `{{name}}` in
   * the text fields above, which are stored as given: filled in for people,
   * marked as data for the agent.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  untrustedInputs: ApiTypes.UntrustedInput[];

  @Column({ type: 'uuid' })
  agentId: string;

  /** Pinned at creation: runs are reproducible and evaluable per version. */
  @Column({ type: 'uuid' })
  agentVersionId: string;

  /** The Pistis service account the task runs as (never a user). */
  @Column({ type: 'uuid' })
  serviceAccountId: string;

  /** Who created it (a token's `sub`). */
  @Column({ type: 'text' })
  requestedBy: string;

  @Column({ type: 'text' })
  status: TaskStatus;

  @Column({ type: 'text', nullable: true })
  failureReason: TaskFailureReason | null;

  /** While `paused`: the budget that ran out (docs/models.md). */
  @Column({ type: 'text', nullable: true })
  pausedFor: BudgetScope | null;

  /** Tasks under the same top-level task that must succeed first. */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  dependsOn: string[];

  /** 1, plus one per retry. */
  @Column({ type: 'integer', default: 1 })
  attempt: number;

  /** The caller's `Idempotency-Key` (or a command's message ID). */
  @Column({ type: 'text' })
  idempotencyKey: string;

  /** Artifact kinds that need approval (`*`: all); pinned at creation. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  reviewArtifactKinds: string[];

  /** The agent that reviews before a person does (docs/agent-reviews.md), its version pinned. */
  @Column({ type: 'jsonb', nullable: true })
  reviewAgent: Required<ApiTypes.TaskReviewAgent> | null;

  /** The definition of done, fixed at creation (docs/tasks.md). */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  acceptanceCriteria: ApiTypes.AcceptanceCriterion[];

  /** Times the task has entered `awaiting_review`. */
  @Column({ type: 'integer', default: 0 })
  reviewRound: number;

  /**
   * The repository link (Proxenos) it works in, its own or its parent's
   * (docs/git.md); checked when it runs.
   */
  @Column({ type: 'uuid', nullable: true })
  repositoryLinkId: string | null;

  /**
   * A replay's commit (`TaskRepository.baseCommit`): the task starts from it
   * and nothing is pushed. Its own or its parent's.
   */
  @Column({ type: 'text', nullable: true })
  repositoryBaseCommit: string | null;

  /**
   * The commit its first checkout started from (an execution's
   * `repository.baseSha`): what a replay of it starts from
   * (`briefOf`'s `replay`).
   */
  @Column({ type: 'text', nullable: true })
  repositoryStartCommit: string | null;

  /**
   * Its concurrency key and policy (docs/tasks.md, Concurrency), on a
   * top-level task: with `queue`, it isn't started while an older
   * unfinished task of its project has the same key.
   */
  @Column({ type: 'text', nullable: true })
  concurrencyKey: string | null;

  @Column({ type: 'text', nullable: true })
  concurrencyPolicy: ConcurrencyPolicy | null;

  /**
   * Its concurrency group and limit (docs/tasks.md, Concurrency), on a
   * top-level task: it isn't started while `concurrencyMaxActive` of its
   * group's trees in the project hold a slot (Kairos: one per automation).
   */
  @Column({ type: 'text', nullable: true })
  concurrencyGroup: string | null;

  @Column({ type: 'int', nullable: true })
  concurrencyMaxActive: number | null;

  /**
   * Files it starts from (Loculus, docs/files.md), copied into its sandbox's
   * `/workspace/inputs` when it runs.
   */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  inputFileIds: string[];

  /**
   * Artifacts it starts from (docs/tasks.md, Inputs from dependencies): a
   * task it depends on (its primary artifact, or a deliverable's) or an
   * artifact by ID, read when it runs.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  inputArtifacts: ApiTypes.TaskInputArtifact[];

  /**
   * The spec it implements, as read when it was created (docs/tasks.md,
   * Spec-driven development); its requirements and criteria are the task's.
   */
  @Column({ type: 'jsonb', nullable: true })
  spec: ApiTypes.PinnedTaskSpec | null;

  /**
   * The knowledge pinned on it (docs/tasks.md, `context`): each item and the
   * version it got. Their text is in `contextContent`.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  context: ApiTypes.PinnedTaskContext[];

  /** The pinned items' text, for the runner's prompt; not read with the task. */
  @Column({ type: 'jsonb', default: () => "'[]'", select: false })
  contextContent?: PinnedKnowledge[];

  /** The template version it was created from (docs/tasks.md), if any. */
  @Column({ type: 'uuid', nullable: true })
  taskTemplateId: string | null;

  @Column({ type: 'integer', nullable: true })
  taskTemplateVersion: number | null;

  /** Where it came from, when not from a request: a council's or a task's plan. */
  @Column({ type: 'jsonb', nullable: true })
  origin: ApiTypes.TaskOrigin | null;

  /**
   * The `task_plan` artifact that became its subtasks, which it waits on
   * (docs/tasks.md, Task plans); null without one.
   */
  @Column({ type: 'jsonb', nullable: true })
  plan: ApiTypes.TaskPlanReference | null;

  /**
   * While its agent revises the plan after a subtask failed (docs/tasks.md,
   * Subtask failure); cleared when a revised plan becomes subtasks.
   */
  @Column({ type: 'jsonb', nullable: true })
  planFailure: ApiTypes.TaskPlanFailure | null;

  /**
   * The Ergon work item it's done for (Kairos's `ergon.work-assigned`), with
   * every field set; fixed at creation.
   */
  @Column({ type: 'jsonb', nullable: true })
  workContext: StoredWorkContext | null;

  /**
   * The finished tasks it learns from (a skill curator's `evidence`,
   * ../docs/skill-evolution.md), checked when it was created.
   */
  @Column({ type: 'jsonb', nullable: true })
  evidenceTaskIds: string[] | null;

  /**
   * The person a platform service asked for it on behalf of (Kairos: the
   * automation's creator), for a routine agent's ownership rule
   * (../docs/routines.md).
   */
  @Column({ type: 'text', nullable: true })
  onBehalfOf: string | null;

  /**
   * Its scaffold (../docs/archeion.md, Scaffolds on tasks), pinned when it
   * was created: Archeion's exact version and parameters.
   */
  @Column({ type: 'jsonb', nullable: true })
  scaffold: StoredScaffold | null;

  /** A succeeded task's outcome (docs/tasks.md, Primary artifact). */
  @Column({ type: 'uuid', nullable: true })
  primaryArtifactId: string | null;

  /**
   * A queued task isn't started before this (backoff after a failure); a
   * delivering one isn't delivered before it (a delivery's lease, or its
   * backoff).
   */
  @Column({ type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  /** Tries at delivering (opening pull requests) since it last succeeded. */
  @Column({ type: 'integer', default: 0 })
  deliveryAttempts: number;

  /**
   * A top-level task whose tree's branch should go (docs/git.md: the tree
   * failed or was cancelled, or its pull request was merged or closed);
   * not before this time. Null: nothing to clean up.
   */
  @Column({ type: 'timestamptz', nullable: true })
  branchCleanupAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  /** When it entered its current status (docs/outcomes.md). */
  @Column({ type: 'timestamptz' })
  statusSince: Date;

  /** Seconds spent `paused` on a budget, over its life. */
  @Column({ type: 'integer', default: 0 })
  pausedSeconds: number;

  /** Seconds spent `awaiting_review`, over its life. */
  @Column({ type: 'integer', default: 0 })
  reviewWaitSeconds: number;

  /** Incremented on every change; the `aggregateVersion` of its events. */
  @Column({ type: 'integer', default: 1 })
  version: number;
}
