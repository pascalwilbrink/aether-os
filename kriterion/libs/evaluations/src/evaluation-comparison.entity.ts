import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

/**
 * One suite version run against two versions of an agent at once, a
 * baseline and a candidate, as two evaluations (`comparisonId` on each),
 * judged case by case once both complete (../docs/skill-evolution.md, A
 * paired comparison).
 */
@Entity({ name: 'evaluation_comparisons' })
@Unique('uq_evaluation_comparisons_organization_id_idempotency_key', [
  'organizationId',
  'idempotencyKey',
])
@Check(
  'ck_evaluation_comparisons_status',
  `status IN ('running', 'completed', 'cancelled')`,
)
@Check(
  'ck_evaluation_comparisons_cancel_reason',
  `cancel_reason IS NULL OR cancel_reason IN ('requested', 'cost_limit')`,
)
// Keyset pagination: a project's comparisons, newest first.
@Index('ix_evaluation_comparisons_project_id_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
export class EvaluationComparisonEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_evaluation_comparisons',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid' })
  suiteId: string;

  @Column({ type: 'uuid' })
  suiteVersionId: string;

  @Column({ type: 'integer' })
  suiteVersion: number;

  @Column({ type: 'uuid' })
  agentId: string;

  @Column({ type: 'uuid' })
  baselineAgentVersionId: string;

  @Column({ type: 'uuid' })
  candidateAgentVersionId: string;

  @Column({ type: 'uuid' })
  baselineEvaluationId: string;

  @Column({ type: 'uuid' })
  candidateEvaluationId: string;

  @Column({ type: 'uuid' })
  serviceAccountId: string;

  @Column({ type: 'integer' })
  repetitions: number;

  /** Cases not run: made from a held-out task (a candidate's evidence). */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  heldOutCaseKeys: string[];

  @Column({ type: 'text' })
  status: ApiTypes.EvaluationStatus;

  /** Set when both evaluations complete. */
  @Column({ type: 'jsonb', nullable: true })
  verdicts: ApiTypes.ComparisonVerdicts | null;

  /** The whole comparison's cap; each evaluation has half. */
  @Column({ type: 'numeric', precision: 15, scale: 6, nullable: true })
  maxCostUsd: string | null;

  @Column({ type: 'text' })
  idempotencyKey: string;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  cancelReason: ApiTypes.EvaluationCancellation['reason'] | null;

  @Column({ type: 'text', nullable: true })
  cancelledBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;
}
