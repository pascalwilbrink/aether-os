import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@themis/core';

@Entity({ name: 'policy_sets' })
@Check('ck_policy_sets_status', `status IN ('active', 'archived')`)
@Check(
  'ck_policy_sets_scope',
  `(scope = 'project' AND project_id IS NOT NULL) OR (scope IN ('organization', 'agent') AND project_id IS NULL)`,
)
// Keyset pagination: an organization's sets, and a project's, newest first.
@Index('ix_policy_sets_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
@Index('ix_policy_sets_project_id_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
export class PolicySetEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  scope: ApiTypes.PolicySetScope;

  /** A `project` set's project; null for the others. */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  status: ApiTypes.PolicySetStatus;

  /** The version that applies now, if any. */
  @Column({ type: 'uuid', nullable: true })
  publishedVersionId: string | null;

  /** Grows by one with each change: its events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
