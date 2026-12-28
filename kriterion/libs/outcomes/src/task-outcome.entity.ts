import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

export type OutcomeReview = ApiTypes.AgentOutcome['review'];
export type OutcomeDelivery = ApiTypes.AgentOutcome['delivery'];
export type OutcomeSkill = ApiTypes.AgentOutcome['skills'][number];
export interface OutcomeKnowledge {
  source: 'seshat' | 'episteme';
  refId: string;
  version: number | null;
  use: 'pinned' | 'found' | 'read';
}

/**
 * One finished task's outcome (docs/outcomes.md), folded from Hephaestus's
 * events in whatever order they come: the first event about a task makes
 * the row, `task.created` fills in who did it (`agentVersionId`), and only
 * rows with both that and a final `status` are counted. IDs and figures
 * only, never content.
 */
@Entity({ name: 'task_outcomes' })
@Check(
  'ck_task_outcomes_status',
  `status IS NULL OR status IN ('succeeded', 'failed', 'cancelled')`,
)
@Check(
  'ck_task_outcomes_origin',
  `origin IS NULL OR origin IN ('person', 'automation', 'subtask', 'evaluation')`,
)
@Check(
  'ck_task_outcomes_review',
  `review IN ('none', 'approved', 'approved_after_changes', 'rejected')`,
)
@Check(
  'ck_task_outcomes_delivery',
  `delivery IN ('none', 'pull_request_open', 'merged', 'closed_unmerged')`,
)
// Summaries and comparisons: an organization's outcomes by version or agent.
@Index('ix_task_outcomes_org_version_finished', [
  'organizationId',
  'agentVersionId',
  'finishedAt',
])
@Index('ix_task_outcomes_org_agent_finished', [
  'organizationId',
  'agentId',
  'finishedAt',
])
// A project's list, the latest finished first.
@Index('ix_task_outcomes_project_finished_task', [
  'projectId',
  'finishedAt',
  'taskId',
])
// Retention.
@Index('ix_task_outcomes_updated_at', ['updatedAt'])
@Index('ix_task_outcomes_cost_pending', ['finishedAt'], {
  where: '"status" IS NOT NULL AND "cost_checked_at" IS NULL',
})
export class TaskOutcomeEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_task_outcomes' })
  taskId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid', nullable: true })
  topLevelTaskId: string | null;

  @Column({ type: 'uuid', nullable: true })
  parentTaskId: string | null;

  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  /** Null until `task.created` is seen: the row isn't counted before. */
  @Column({ type: 'uuid', nullable: true })
  agentVersionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  taskTemplateId: string | null;

  @Column({ type: 'integer', nullable: true })
  taskTemplateVersion: number | null;

  @Column({ type: 'text', nullable: true })
  origin: ApiTypes.OutcomeOrigin | null;

  /** When the task was created (`task.created`'s `occurredAt`). */
  @Column({ type: 'timestamptz', nullable: true })
  createdAt: Date | null;

  @Column({ type: 'text', nullable: true })
  status: ApiTypes.OutcomeStatus | null;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ type: 'text', nullable: true })
  cancelledBy: string | null;

  /** When it reached its latest final status: a retried task's last end wins. */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  /** From `task.outcome-recorded`, the latest by `occurredAt`. */
  @Column({ type: 'integer', nullable: true })
  executions: number | null;

  @Column({ type: 'integer', default: 0 })
  pausedSeconds: number;

  @Column({ type: 'integer', default: 0 })
  reviewWaitSeconds: number;

  @Column({ type: 'timestamptz', nullable: true })
  outcomeRecordedAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  verificationRounds: number;

  /** The earliest verification's `occurredAt`: its result is the first round's. */
  @Column({ type: 'timestamptz', nullable: true })
  firstVerifiedAt: Date | null;

  @Column({ type: 'boolean', nullable: true })
  firstRoundPassed: boolean | null;

  /** Whether any verification checked anything (the task had criteria). */
  @Column({ type: 'boolean', default: false })
  checked: boolean;

  @Column({ type: 'integer', default: 0 })
  agentReviewRounds: number;

  @Column({ type: 'integer', default: 0 })
  agentReviewBlockingFindings: number;

  /** People's decisions on the task's drafts. */
  @Column({ type: 'integer', default: 0 })
  approvals: number;

  @Column({ type: 'integer', default: 0 })
  rejections: number;

  @Column({ type: 'integer', default: 0 })
  changesRequested: number;

  @Column({ type: 'text', default: 'none' })
  review: OutcomeReview;

  @Column({ type: 'text', default: 'none' })
  delivery: OutcomeDelivery;

  @Column({ type: 'timestamptz', nullable: true })
  deliveryAt: Date | null;

  @Column({ type: 'double precision', nullable: true })
  judgeScore: number | null;

  /**
   * What the task's own model calls cost (Pylon, without its subtasks'),
   * US dollars; null before it's read or when a call's model has no price.
   */
  @Column({ type: 'numeric', precision: 18, scale: 6, nullable: true })
  costUsd: string | null;

  /** When the cost was read (`OutcomeCostCollector`); null: still to read. */
  @Column({ type: 'timestamptz', nullable: true })
  costCheckedAt: Date | null;

  /**
   * When the outcome Hephaestus announced (`task.outcome-announced`, the
   * backfill) was taken whole: the events about the task from before it
   * are in it, so they're left out.
   */
  @Column({ type: 'timestamptz', nullable: true })
  announcedAt: Date | null;

  /** Counted from recorded and withdrawn ratings, so briefly below 0 out of order. */
  @Column({ type: 'integer', default: 0 })
  feedbackGood: number;

  @Column({ type: 'integer', default: 0 })
  feedbackBad: number;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  skills: OutcomeSkill[];

  @Column({ type: 'jsonb', default: () => `'[]'` })
  knowledge: OutcomeKnowledge[];

  @Column({ type: 'integer', default: 1 })
  version: number;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
