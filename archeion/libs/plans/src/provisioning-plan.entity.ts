import { Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@archeion/core';

/**
 * A provisioning plan: a composition kept, immutable, as the steps to
 * apply (`../../docs/archeion.md`, Provisioning plans). Initium applies it.
 */
@Entity({ name: 'provisioning_plans' })
// One plan per caller and Idempotency-Key.
@Unique('uq_provisioning_plans_organization_creator_key', [
  'organizationId',
  'createdBy',
  'idempotencyKey',
])
// Keyset pagination: the organization's plans, newest first.
@Index('ix_provisioning_plans_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
export class ProvisioningPlanEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_provisioning_plans',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The existing project it was made for, or null. */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'text' })
  sourceKind: 'template' | 'starter-kit';

  @Column({ type: 'text' })
  sourceName: string;

  @Column({ type: 'text', nullable: true })
  sourceDisplayName: string | null;

  @Column({ type: 'uuid' })
  sourceVersionId: string;

  @Column({ type: 'text' })
  sourceVersion: string;

  /** The root's parameters, as given. */
  @Column({ type: 'jsonb' })
  parameters: Record<string, unknown>;

  @Column({ type: 'jsonb' })
  composition: ApiTypes.CompositionNode[];

  @Column({ type: 'jsonb' })
  steps: ApiTypes.PlanStep[];

  @Column({ type: 'jsonb' })
  files: ApiTypes.PlanFile[];

  @Column({ type: 'text' })
  inputsSha256: string;

  @Column({ type: 'text' })
  outputSha256: string;

  @Column({ type: 'text' })
  idempotencyKey: string;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
