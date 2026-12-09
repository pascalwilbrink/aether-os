import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

@Entity({ name: 'suites' })
@Check('ck_suites_status', `status IN ('active', 'archived')`)
@Check('ck_suites_latest_version', 'latest_version >= 0')
// Keyset pagination: an organization's suites, newest first.
@Index('ix_suites_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
export class SuiteEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  status: ApiTypes.SuiteStatus;

  /** The newest version's number; 0 without one. */
  @Column({ type: 'integer' })
  latestVersion: number;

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
