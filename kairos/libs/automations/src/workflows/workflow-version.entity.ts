import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

import type { WorkflowDefinition } from './definitions.js';

/**
 * One version of a workflow's steps: a `draft` (replaceable), `published`
 * (one per workflow) or `deprecated`. Runs pin the version they start with.
 */
@Entity({ name: 'workflow_versions' })
@Check(
  'ck_workflow_versions_status',
  `status IN ('draft', 'published', 'deprecated')`,
)
@Index('uq_workflow_versions_workflow_id_number', ['workflowId', 'number'], {
  unique: true,
})
// Keyset pagination: a workflow's versions, newest first.
@Index('ix_workflow_versions_workflow_id_created_at_id', [
  'workflowId',
  'createdAt',
  'id',
])
export class WorkflowVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  workflowId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'integer' })
  number: number;

  @Column({ type: 'text' })
  status: ApiTypes.WorkflowVersionStatus;

  @Column({ type: 'jsonb' })
  definition: WorkflowDefinition;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** Its revision (ETag). */
  @Column({ type: 'integer' })
  version: number;
}
