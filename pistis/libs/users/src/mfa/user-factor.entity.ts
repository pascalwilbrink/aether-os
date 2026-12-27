import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';

import { UserEntity } from '../user.entity.js';

/** Which kind of second factor (`../../../../docs/mfa.md`); passkeys come later. */
export type UserFactorKind = 'totp';

/**
 * A user's second factor: for now an authenticator app (TOTP), its secret
 * sealed with `MFA_ENCRYPTION_KEYS` (`SecretBox`). Kept from when it's
 * added, but only counts once confirmed with a code it produced
 * (`confirmedAt`); an unconfirmed one is dropped after 10 minutes. Deleted
 * with the user, and when the account is erased.
 */
@Entity({ name: 'user_factors' })
@Check('ck_user_factors_kind', `kind IN ('totp')`)
@Index('ix_user_factors_user_id', ['userId'])
export class UserFactorEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'pk_user_factors' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_user_factors_user_id',
  })
  user?: UserEntity;

  @Column({ type: 'text' })
  kind: UserFactorKind;

  /** What the person called it ("Phone"). */
  @Column({ type: 'text' })
  name: string;

  /** The TOTP secret, sealed (`SecretBox`), and the key that sealed it. */
  @Column({ type: 'text' })
  secretCiphertext: string;

  @Column({ type: 'text' })
  keyId: string;

  /** The last TOTP step used: that code, and older ones, never work again. */
  @Column({ type: 'integer', nullable: true })
  lastStep: number | null;

  /** When a code it produced confirmed it; null while it's being added. */
  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;
}
