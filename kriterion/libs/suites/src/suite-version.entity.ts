import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

/** A suite's cases as they were when this version was made: never changed. */
@Entity({ name: 'suite_versions' })
@Unique('uq_suite_versions_suite_id_version', ['suiteId', 'version'])
@Check('ck_suite_versions_version', 'version >= 1')
// Keyset pagination per suite: highest version first.
@Index('ix_suite_versions_suite_id_version_id', ['suiteId', 'version', 'id'])
export class SuiteVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  suiteId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'integer' })
  version: number;

  /** With every `judge` check's evaluator version pinned. */
  @Column({ type: 'jsonb' })
  cases: ApiTypes.SuiteCase[];

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
