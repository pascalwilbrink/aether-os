import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kriterion/core';

@Entity({ name: 'evaluators' })
@Check('ck_evaluators_status', `status IN ('active', 'archived')`)
// Keyset pagination: an organization's evaluators, newest first.
@Index('ix_evaluators_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
export class EvaluatorEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  status: ApiTypes.EvaluatorStatus;

  /** The version new `judge` criteria pin, if any. */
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
