import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

export type PushDeliveryStatus =
  'pending' | 'sent' | 'failed' | 'skipped' | 'expired';

/**
 * A notification pushed to its recipient's phones (`../docs/push.md`,
 * Sending): recorded in the notification's transaction, sent by
 * `PushDispatcher` to every subscription the user has when it goes, and
 * retried only for the installations that failed.
 */
@Entity('push_deliveries')
@Check(
  'ck_push_deliveries_status',
  `status IN ('pending', 'sent', 'failed', 'skipped', 'expired')`,
)
@Check('ck_push_deliveries_priority', `priority IN ('high', 'normal')`)
@Index('ix_push_deliveries_due', ['nextAttemptAt'], {
  where: `status = 'pending'`,
})
export class PushDeliveryEntity {
  @PrimaryColumn('uuid')
  notificationId: string;

  @Column('text')
  status: PushDeliveryStatus;

  /** FCM's Android priority: `high` for what's pushed by default. */
  @Column('text')
  priority: 'high' | 'normal';

  @Column('integer')
  attempts: number;

  /** When it's due; also the lease of a try in progress. */
  @Column('timestamptz')
  nextAttemptAt: Date;

  /**
   * The installations still to send to after a try some failed; null
   * before the first try (every subscription the user has then).
   */
  @Column('jsonb', { nullable: true })
  remaining: string[] | null;

  /** Why it failed, was skipped or expired. */
  @Column('text', { nullable: true })
  reason: string | null;

  @Column('timestamptz', { nullable: true })
  sentAt: Date | null;

  @Column('timestamptz')
  createdAt: Date;

  @Column('timestamptz')
  updatedAt: Date;
}
