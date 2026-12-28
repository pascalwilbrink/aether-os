import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { UserStatus } from './user-transitions.js';

/** A person, as Pistis knows them. `id` is their `sub` in every token. */
@Entity({ name: 'users' })
@Check('ck_users_status', `status IN ('active', 'disabled', 'deleted')`)
// Keyset pagination: newest first, tie-broken by ID.
@Index('ix_users_created_at_id', ['createdAt', 'id'])
export class UserEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'text' })
  displayName: string;

  /** Contact only; never used to find or link a user. */
  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'text' })
  status: UserStatus;

  /**
   * Whether `email` is verified: one of the user's linked identities last
   * reported `email_verified` for this address (`VerifiedEmails`). Kept so
   * a change bumps `version`; never used to find or link a user.
   */
  @Column({ type: 'boolean', default: false })
  emailVerified: boolean;

  /**
   * Whether the user has a confirmed second factor (`docs/mfa.md`), kept in
   * the factors' transaction; a change bumps `version` (`user.updated`).
   */
  @Column({ type: 'boolean', default: false })
  mfaEnabled: boolean;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastSignInAt: Date | null;

  /** When the account was erased (`status: deleted`, a tombstone). */
  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /**
   * 1 when created, one more with every change other services hear of (the
   * profile, the status): the `aggregateVersion` of the user's events.
   * Signing in doesn't count.
   */
  @Column({ type: 'integer', default: 1 })
  version: number;
}
