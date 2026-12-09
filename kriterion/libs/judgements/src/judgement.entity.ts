import { Check, Column, Entity, PrimaryColumn, Unique } from 'typeorm';

/**
 * A judgement of one criterion in one verification round. The subjects
 * judged are never kept: they're the task's artifacts, in Hephaestus.
 */
@Entity({ name: 'judgements' })
// The Idempotency-Key, per organization.
@Unique('uq_judgements_organization_id_idempotency_key', [
  'organizationId',
  'idempotencyKey',
])
@Check('ck_judgements_score', 'score >= 0 AND score <= 1')
@Check('ck_judgements_threshold', 'threshold >= 0 AND threshold <= 1')
export class JudgementEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid' })
  taskId: string;

  @Column({ type: 'uuid' })
  executionId: string;

  @Column({ type: 'integer' })
  round: number;

  @Column({ type: 'text' })
  criterionKey: string;

  @Column({ type: 'uuid' })
  evaluatorId: string;

  @Column({ type: 'uuid' })
  evaluatorVersionId: string;

  @Column({ type: 'text' })
  idempotencyKey: string;

  @Column({ type: 'double precision' })
  threshold: number;

  @Column({ type: 'double precision' })
  score: number;

  @Column({ type: 'boolean' })
  passed: boolean;

  @Column({ type: 'text' })
  reasoning: string;

  /** The model that judged: `{ provider, model }`. */
  @Column({ type: 'jsonb' })
  model: { provider: string; model: string };

  @Column({ type: 'integer', nullable: true })
  inputTokens: number | null;

  @Column({ type: 'integer', nullable: true })
  outputTokens: number | null;

  /** The task's service account. */
  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
