import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';

import { UserEntity } from './user.entity.js';

/** What an emailed link is for. */
export type EmailTokenPurpose = 'verify_email' | 'reset_password';

/**
 * A single-use link Pistis emailed to a user: to verify their address or
 * reset their password. Only the token's SHA-256 is kept (a random 256-bit
 * value needs no slow hash, and is found directly); the address it was sent
 * to, so it stops working when the user's address changes; when it expires
 * and when it was used. A new one of the same purpose replaces the unused
 * ones; deleted with the user.
 */
@Entity({ name: 'email_tokens' })
@Index('ix_email_tokens_user_id_purpose', ['userId', 'purpose'])
export class EmailTokenEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'pk_email_tokens' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_email_tokens_user_id',
  })
  user?: UserEntity;

  @Column({ type: 'text' })
  purpose: EmailTokenPurpose;

  /** SHA-256 of the token, hex. */
  @Index('uq_email_tokens_token_hash', { unique: true })
  @Column({ type: 'text' })
  tokenHash: string;

  /** The address the link went to (as the user's address was then). */
  @Column({ type: 'text' })
  email: string;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
