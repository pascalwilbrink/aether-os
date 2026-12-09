import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

/** A suite version run against an agent version in a project. */
@Entity({ name: 'evaluations' })
// The Idempotency-Key, per organization.
@Unique('uq_evaluations_organization_id_idempotency_key', [
  'organizationId',
  'idempotencyKey',
])
@Check('ck_evaluations_status', `status IN ('running', 'completed')`)
@Check('ck_evaluations_repetitions', 'repetitions >= 1 AND repetitions <= 5')
// Keyset pagination: a project's evaluations, newest first.
@Index('ix_evaluations_project_id_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
export class EvaluationEntity {
  @PrimaryColumn({ type: 'uuid' })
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
  agentVersionId: string;

  @Column({ type: 'uuid' })
  serviceAccountId: string;

  @Column({ type: 'integer' })
  repetitions: number;

  @Column({ type: 'text' })
  status: ApiTypes.EvaluationStatus;

  /** Kept current as results come in. */
  @Column({ type: 'jsonb' })
  summary: ApiTypes.EvaluationSummary;

  @Column({ type: 'text' })
  idempotencyKey: string;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
