import {
  Check,
  Column,
  Entity,
  Index,
  PrimaryColumn,
  Unique,
  VersionColumn,
} from 'typeorm';

import type { ApiTypes } from '@themis/core';

@Entity({ name: 'policy_set_versions' })
@Unique('uq_policy_set_versions_policy_set_id_version', [
  'policySetId',
  'version',
])
@Check(
  'ck_policy_set_versions_status',
  `status IN ('draft', 'published', 'deprecated')`,
)
@Check('ck_policy_set_versions_version', 'version >= 1')
// Keyset pagination per set: highest version first.
@Index('ix_policy_set_versions_policy_set_id_version_id', [
  'policySetId',
  'version',
  'id',
])
// The bundle: every published and deprecated version.
@Index('ix_policy_set_versions_status', ['status'])
export class PolicySetVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  policySetId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  status: ApiTypes.PolicySetVersionStatus;

  @Column({ type: 'jsonb' })
  modules: ApiTypes.PolicyModule[];

  @Column({ type: 'jsonb' })
  params: Record<string, unknown>;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** Grows with every change to the version: its `ETag`. */
  @VersionColumn()
  revision: number;
}
