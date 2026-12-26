import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { StepRecord } from './steps.js';

/**
 * A provisioning plan applied (`../../docs/archeion.md`, Applying plans):
 * its steps as they were when it started (`steps`, `jsonb`), each with what
 * it made; one per plan.
 */
@Entity({ name: 'plan_applications' })
@Check(
  'ck_plan_applications_status',
  `status IN ('running', 'stopped', 'completed')`,
)
@Unique('uq_plan_applications_organization_id_plan_id', [
  'organizationId',
  'planId',
])
// A person's applications in an organization, newest first.
@Index('ix_plan_applications_organization_id_created_by_created_at_id', [
  'organizationId',
  'createdBy',
  'createdAt',
  'id',
])
export class PlanApplicationEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_plan_applications',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  planId: string;

  @Column({ type: 'text' })
  status: 'running' | 'stopped' | 'completed';

  /** The plan's project: an ID, or `$ref:steps.<key>.id` until it's made. */
  @Column({ type: 'text', nullable: true })
  projectRef: string | null;

  @Column({ type: 'uuid', nullable: true })
  serviceAccountId: string | null;

  @Column({ type: 'uuid', nullable: true })
  repositoryId: string | null;

  @Column({ type: 'jsonb' })
  steps: StepRecord[];

  /** The person's Pistis `sub`. */
  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** Bumped by every change; the events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;
}
