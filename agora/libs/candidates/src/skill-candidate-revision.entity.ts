import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/** How far a revision's evaluation got; its comparisons are their own rows. */
export interface RevisionEvaluation {
  status: ApiTypes.SkillCandidateEvaluation['status'];
  reason: ApiTypes.SkillCandidateEvaluation['reason'];
  meetsBar: boolean | null;
  complete: boolean;
}

/** One revision of a candidate: its files (never changed) and what became of them. */
@Entity({ name: 'skill_candidate_revisions' })
@Unique('uq_skill_candidate_revisions_candidate_id_revision', [
  'candidateId',
  'revision',
])
export class SkillCandidateRevisionEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_skill_candidate_revisions',
  })
  id: string;

  @Column({ type: 'uuid' })
  candidateId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'integer' })
  revision: number;

  /** `SKILL.md`'s; empty when the folder isn't a skill. */
  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  rationale: string;

  /** Up to 1 MiB: only loaded when asked for. */
  @Column({ type: 'jsonb', select: false })
  files?: ApiTypes.SkillFile[];

  @Column({ type: 'integer' })
  fileCount: number;

  @Column({ type: 'integer' })
  sizeBytes: number;

  @Column({ type: 'jsonb' })
  checks: ApiTypes.SkillCandidateChecks;

  @Column({ type: 'uuid', nullable: true })
  trialAgentVersionId: string | null;

  @Column({ type: 'jsonb' })
  evaluation: RevisionEvaluation;

  @Column({ type: 'jsonb', nullable: true })
  review: ApiTypes.SkillCandidateReview | null;

  @Column({ type: 'jsonb' })
  source: ApiTypes.SkillCandidateSource;

  @Column({ type: 'text' })
  proposedBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
