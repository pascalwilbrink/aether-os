import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/**
 * Something that belongs to work (ergon/CLAUDE.md, WorkArtifact): what it
 * is and where it lives, never its content. Kept once per organization
 * (`externalKey`) and linked to work items with a role; forgotten when no
 * work item links it any more.
 */
@Entity({ name: 'work_artifacts' })
@Check(
  'ck_work_artifacts_kind',
  `kind IN ('file', 'pull_request', 'knowledge_item', 'task_artifact', 'link')`,
)
@Index(
  'ux_work_artifacts_organization_external_key',
  ['organizationId', 'externalKey'],
  { unique: true },
)
export class WorkArtifactEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  kind: ApiTypes.WorkArtifactKind;

  /** Where it lives, as one key: `file:<id>`, `github:<owner/name>#<n>`, … */
  @Column({ type: 'text' })
  externalKey: string;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @Column({ type: 'text', nullable: true })
  repository: string | null;

  @Column({ type: 'integer', nullable: true })
  number: number | null;

  @Column({ type: 'uuid', nullable: true })
  knowledgeItemId: string | null;

  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  /** Hephaestus's artifact. */
  @Column({ type: 'uuid', nullable: true })
  artifactId: string | null;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  /** A pull request's or a Hephaestus artifact's last known state. */
  @Column({ type: 'text', nullable: true })
  state: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  stateUpdatedAt: Date | null;

  /** The owner's version of `state`, so an older event never overwrites a newer one. */
  @Column({ type: 'integer', nullable: true })
  stateVersion: number | null;

  @Column({ type: 'jsonb', nullable: true })
  createdBy: ApiTypes.Actor | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
