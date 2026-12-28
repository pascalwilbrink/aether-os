import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { SkillFile } from './skill.types.js';

/**
 * A skill candidate's revision (Agora's, copied from
 * `skill-candidate.trial-opened`): the files a candidate's trial agent
 * version runs in place of the skill version it improves
 * (../../../../docs/skill-evolution.md). Never changed.
 */
@Entity({ name: 'skill_candidate_revisions' })
@Index(
  'uq_skill_candidate_revisions_candidate_revision',
  ['candidateId', 'revision'],
  { unique: true },
)
export class SkillCandidateRevisionEntity {
  /** The revision's ID in Agora. */
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  candidateId: string;

  @Column({ type: 'integer' })
  revision: number;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  /** Up to 1 MiB: only loaded for a run (`SkillsService.forRun`). */
  @Column({ type: 'jsonb', select: false })
  files?: SkillFile[];

  @Column({ type: 'integer' })
  fileCount: number;

  @Column({ type: 'integer' })
  sizeBytes: number;

  @Column({ type: 'uuid' })
  trialAgentVersionId: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
