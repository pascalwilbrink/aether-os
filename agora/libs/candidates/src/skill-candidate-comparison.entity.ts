import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/**
 * One of Kriterion's comparisons for a revision: its ID is the
 * `evaluation-comparison.create` command's `eventId`, which Kriterion's
 * answers carry as `idempotencyKey`.
 */
@Entity({ name: 'skill_candidate_comparisons' })
@Check(
  'ck_skill_candidate_comparisons_role',
  `role IN ('target', 'regression')`,
)
@Check(
  'ck_skill_candidate_comparisons_status',
  `status IN ('requested', 'running', 'completed', 'cancelled', 'rejected')`,
)
@Index('ix_skill_candidate_comparisons_candidate_id_revision', [
  'candidateId',
  'revision',
])
export class SkillCandidateComparisonEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_skill_candidate_comparisons',
  })
  id: string;

  @Column({ type: 'uuid' })
  candidateId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'integer' })
  revision: number;

  @Column({ type: 'text' })
  role: ApiTypes.SkillCandidateComparison['role'];

  @Column({ type: 'uuid' })
  suiteId: string;

  @Column({ type: 'uuid', nullable: true })
  comparisonId: string | null;

  @Column({ type: 'text' })
  status: ApiTypes.SkillCandidateComparison['status'];

  @Column({ type: 'jsonb', nullable: true })
  verdicts: ApiTypes.SkillCandidateVerdicts | null;

  @Column({ type: 'text', nullable: true })
  code: string | null;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
