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

/** Which kind of second factor (`../../../../docs/mfa.md`). */
export type UserFactorKind = 'totp' | 'webauthn';

/**
 * A user's second factor: an authenticator app (TOTP), its secret sealed
 * with `MFA_ENCRYPTION_KEYS` (`SecretBox`), or a passkey or security key
 * (WebAuthn), its credential's public key. An app is kept from when it's
 * added, but only counts once confirmed with a code it produced
 * (`confirmedAt`); an unconfirmed one is dropped after 10 minutes. A
 * WebAuthn credential is confirmed when it's registered. Deleted with the
 * user, and when the account is erased.
 */
@Entity({ name: 'user_factors' })
@Check('ck_user_factors_kind', `kind IN ('totp', 'webauthn')`)
@Index('ix_user_factors_user_id', ['userId'])
@Index('uq_user_factors_credential_id', ['credentialId'], { unique: true })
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
  @Column({ type: 'text', nullable: true })
  secretCiphertext: string | null;

  @Column({ type: 'text', nullable: true })
  keyId: string | null;

  /** WebAuthn: the credential's ID (base64url), unique across users. */
  @Column({ type: 'text', nullable: true })
  credentialId: string | null;

  /** WebAuthn: its COSE public key. */
  @Column({ type: 'bytea', nullable: true })
  publicKey: Buffer | null;

  /** WebAuthn: the authenticator's signature counter, last seen (0 when it keeps none). */
  @Column({ type: 'bigint', nullable: true })
  signCount: string | null;

  /** WebAuthn: how the browser may reach it (`usb`, `internal`, `hybrid`, …). */
  @Column({ type: 'text', array: true, nullable: true })
  transports: string[] | null;

  /** WebAuthn: the authenticator's model (AAGUID; zeros when it doesn't say). */
  @Column({ type: 'text', nullable: true })
  aaguid: string | null;

  /** WebAuthn: whether it's synced (a passkey in a password manager), not bound to one device. */
  @Column({ type: 'boolean', nullable: true })
  backedUp: boolean | null;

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
