import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { OnboardingStatus, OnboardingSteps } from './domain/index.js';

/**
 * One person's onboarding (initium/CLAUDE.md): the organization it created
 * and each step's plan and progress (`steps`, `jsonb`: what was asked for and
 * the IDs Polis gave back, never secrets).
 */
@Entity({ name: 'onboardings' })
@Check(
  'ck_onboardings_status',
  `status IN ('in_progress', 'completed', 'abandoned')`,
)
// One in progress per person.
@Index('ux_onboardings_user_in_progress', ['userSub'], {
  unique: true,
  where: `status = 'in_progress'`,
})
// A person's onboardings, newest first.
@Index('ix_onboardings_user_created_at_id', ['userSub', 'createdAt', 'id'])
export class OnboardingEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  /** The person's Pistis `sub`. */
  @Column({ type: 'text' })
  userSub: string;

  @Column({ type: 'text' })
  status: OnboardingStatus;

  /** Once the organization step is done. */
  @Column({ type: 'uuid', nullable: true })
  organizationId: string | null;

  @Column({ type: 'jsonb' })
  steps: OnboardingSteps;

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
