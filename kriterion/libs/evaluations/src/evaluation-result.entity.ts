import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

/**
 * One case and repetition of an evaluation: one Hephaestus task. Its ID is
 * the `task.create` command's `eventId`, so Hephaestus's answers
 * (`task.created`, `task.create-rejected`) name it as their
 * `idempotencyKey`.
 */
@Entity({ name: 'evaluation_results' })
@Check(
  'ck_evaluation_results_status',
  `status IN ('pending', 'running', 'succeeded', 'failed', 'cancelled', 'rejected', 'awaiting_review')`,
)
// Keyset pagination per evaluation: the suite's order.
@Index('ix_evaluation_results_evaluation_id_ordinal_id', [
  'evaluationId',
  'ordinal',
  'id',
])
// Hephaestus's events about the task.
@Index('ix_evaluation_results_task_id', ['taskId'])
export class EvaluationResultEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  evaluationId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The position in the suite: case by case, repetitions together. */
  @Column({ type: 'integer' })
  ordinal: number;

  @Column({ type: 'text' })
  caseKey: string;

  @Column({ type: 'integer' })
  repetition: number;

  @Column({ type: 'text' })
  status: ApiTypes.EvaluationResultStatus;

  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ type: 'jsonb', nullable: true })
  rejection: { code: string; message: string } | null;

  @Column({ type: 'integer' })
  rounds: number;

  @Column({ type: 'boolean', nullable: true })
  firstRoundPassed: boolean | null;

  @Column({ type: 'double precision', nullable: true })
  judgeScore: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
