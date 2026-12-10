import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

/**
 * A workflow (docs/workflows.md): a named process in one project, whose
 * steps are in its versions. Automations start its published version.
 */
@Entity({ name: 'workflows' })
@Check('ck_workflows_status', `status IN ('active', 'archived')`)
// Keyset pagination: a project's workflows, newest first.
@Index('ix_workflows_project_id_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
export class WorkflowEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  status: ApiTypes.WorkflowStatus;

  /** The version automations start; null until one is published. */
  @Column({ type: 'uuid', nullable: true })
  publishedVersionId: string | null;

  /** The highest version number given out; 0 before the first. */
  @Column({ type: 'integer' })
  latestVersion: number;

  /**
   * Its own service account (runs started by hand without one): made on
   * the first such start, disabled when it's archived; null until then.
   */
  @Column({ type: 'uuid', nullable: true })
  serviceAccountId: string | null;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** Its revision (ETag, docs/api.md). */
  @Column({ type: 'integer' })
  version: number;
}
