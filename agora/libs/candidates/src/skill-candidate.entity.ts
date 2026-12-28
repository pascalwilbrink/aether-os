import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/**
 * A proposed skill, or a skill's next version (../../../../docs/skill-evolution.md,
 * Candidates), for one agent (the target agent); its revisions are
 * `skill_candidate_revisions`.
 */
@Entity({ name: 'skill_candidates' })
@Check(
  'ck_skill_candidates_status',
  `status IN ('check_failed', 'evaluating', 'ready', 'below_bar', 'changes_requested', 'approved', 'rejected', 'withdrawn')`,
)
@Index('ix_skill_candidates_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
export class SkillCandidateEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_skill_candidates',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The skill it improves; null for a new skill. */
  @Column({ type: 'uuid', nullable: true })
  skillId: string | null;

  @Column({ type: 'text' })
  name: string;

  /** The skill's version it improves (its latest when proposed). */
  @Column({ type: 'integer', nullable: true })
  baseVersion: number | null;

  @Column({ type: 'uuid' })
  agentId: string;

  @Column({ type: 'text' })
  status: ApiTypes.SkillCandidateStatus;

  @Column({ type: 'integer' })
  latestRevision: number;

  /** The version approving it published. */
  @Column({ type: 'integer', nullable: true })
  skillVersion: number | null;

  @Column({ type: 'jsonb' })
  draftedAgentVersionIds: string[];

  /** One more with every change: its events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
