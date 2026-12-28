import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';

import { UserEntity } from '../user.entity.js';

/**
 * One of a user's recovery codes (`../../../../docs/mfa.md`): only its
 * SHA-256, and when it was used (once). Made again, the old ones are
 * deleted; gone with the user's last factor.
 */
@Entity({ name: 'recovery_codes' })
@Index('uq_recovery_codes_user_id_code_hash', ['userId', 'codeHash'], {
  unique: true,
})
export class RecoveryCodeEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_recovery_codes',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_recovery_codes_user_id',
  })
  user?: UserEntity;

  @Column({ type: 'text' })
  codeHash: string;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
