import {
  Check,
  Column,
  Entity,
  Index,
  PrimaryColumn,
  Unique,
  VersionColumn,
} from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

@Entity({ name: 'evaluator_versions' })
@Unique('uq_evaluator_versions_evaluator_id_version', [
  'evaluatorId',
  'version',
])
@Check(
  'ck_evaluator_versions_status',
  `status IN ('draft', 'published', 'deprecated')`,
)
@Check('ck_evaluator_versions_version', 'version >= 1')
@Check(
  'ck_evaluator_versions_pass_threshold',
  'pass_threshold >= 0 AND pass_threshold <= 1',
)
// Keyset pagination per evaluator: highest version first.
@Index('ix_evaluator_versions_evaluator_id_version_id', [
  'evaluatorId',
  'version',
  'id',
])
export class EvaluatorVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  evaluatorId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  status: ApiTypes.EvaluatorVersionStatus;

  @Column({ type: 'text' })
  rubric: string;

  @Column({ type: 'jsonb' })
  model: ApiTypes.JudgeModel;

  @Column({ type: 'double precision' })
  passThreshold: number;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** Grows with every change to the version: its `ETag`. */
  @VersionColumn()
  revision: number;
}
