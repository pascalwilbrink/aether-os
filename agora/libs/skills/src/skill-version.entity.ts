import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/** One version of a skill: its folder's files, never changed. */
@Entity({ name: 'skill_versions' })
@Check('ck_skill_versions_status', `status IN ('published', 'deprecated')`)
@Index('uq_skill_versions_skill_id_version', ['skillId', 'version'], {
  unique: true,
})
export class SkillVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  skillId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  description: string;

  /** Up to 1 MiB: only loaded when asked for (`SkillsService.loadFiles`). */
  @Column({ type: 'jsonb', select: false })
  files?: ApiTypes.SkillFile[];

  @Column({ type: 'integer' })
  fileCount: number;

  @Column({ type: 'integer' })
  sizeBytes: number;

  /** Deprecated: new agent versions can't choose it; pinned ones run it. */
  @Column({ type: 'text', default: 'published' })
  status: ApiTypes.SkillVersionStatus;

  /** Null for versions published before it was kept (written by hand). */
  @Column({ type: 'jsonb', nullable: true })
  provenance: ApiTypes.SkillVersionProvenance | null;

  @Column({ type: 'timestamptz', nullable: true })
  deprecatedAt: Date | null;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
