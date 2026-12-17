import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/** An artifact belonging to a work item, with a role (ergon/CLAUDE.md, WorkArtifact). */
@Entity({ name: 'work_artifact_links' })
@Check(
  'ck_work_artifact_links_role',
  `role IN ('input', 'output', 'reference', 'evidence', 'deliverable')`,
)
@Index(
  'ux_work_artifact_links_work_item_artifact_role',
  ['workItemId', 'artifactId', 'role'],
  { unique: true },
)
@Index('ix_work_artifact_links_artifact_id', ['artifactId'])
export class WorkArtifactLinkEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  workItemId: string;

  @Column({ type: 'uuid' })
  artifactId: string;

  @Column({ type: 'text' })
  role: ApiTypes.WorkArtifactRole;

  /** Null when Ergon linked it (a task's output). */
  @Column({ type: 'jsonb', nullable: true })
  linkedBy: ApiTypes.Actor | null;

  @Column({ type: 'timestamptz' })
  linkedAt: Date;
}
