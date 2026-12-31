import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kerykes/core';

export type NotificationType = ApiTypes.NotificationType;

/**
 * One entry in a user's inbox (docs/notifications.md, In-app): what
 * happened, in Aether-os's own words, and where to look in Iris. One per
 * recipient and `groupKey`, so a redelivered event or a second event about
 * the same thing (a review round, a budget's month) adds nothing.
 */
@Entity('notifications')
@Check(
  'ck_notifications_type',
  `type IN ('review_requested', 'task_failed', 'task_succeeded', 'task_paused', 'budget_threshold', 'membership_granted', 'plan_review_requested', 'work_assigned', 'work_review_requested', 'workflow_approval_requested', 'invitation_accepted', 'invitation_expired', 'knowledge_review_due', 'knowledge_expired', 'knowledge_indexing_failed', 'plan_application_stopped', 'catalog_share_offered', 'person_account_deleted', 'organization_deletion_requested', 'agent_regression', 'skill_candidate_ready', 'skill_signal_declined', 'meeting_bot_failed', 'organization_export_ready', 'organization_export_failed')`,
)
@Index(
  'uq_notifications_organization_id_recipient_group_key',
  ['organizationId', 'recipient', 'groupKey'],
  { unique: true },
)
@Index('ix_notifications_organization_id_recipient_created_at_id', [
  'organizationId',
  'recipient',
  'createdAt',
  'id',
])
export class NotificationEntity {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  /** The project it's about; null for the organization. */
  @Column('uuid', { nullable: true })
  projectId: string | null;

  /**
   * `projectId`, or the organization's ID for an organization-wide one: the
   * inbox filters on it, as projects the reader may still read plus the
   * organization.
   */
  @Column('uuid')
  scopeId: string;

  /** The user's Pistis `sub`. */
  @Column('text')
  recipient: string;

  @Column('text')
  type: NotificationType;

  @Column('text')
  title: string;

  @Column('text')
  body: string;

  /** A path in Iris (`/orgs/…`). */
  @Column('text')
  link: string;

  @Column('uuid', { nullable: true })
  taskId: string | null;

  @Column('text')
  groupKey: string;

  /** The event it came from. */
  @Column('uuid')
  eventId: string;

  @Column('boolean')
  read: boolean;

  @Column('timestamptz', { nullable: true })
  readAt: Date | null;

  @Column('timestamptz')
  createdAt: Date;
}

export type EmailDeliveryStatus = 'pending' | 'sent' | 'failed' | 'skipped';

/**
 * A notification's email (docs/notifications.md, Delivery): sent by
 * `EmailDispatcher`, retried with backoff, given up as `failed`, or
 * `skipped` (no email sending configured, the user has no address, or no
 * longer has access).
 */
@Entity('email_deliveries')
@Check(
  'ck_email_deliveries_status',
  `status IN ('pending', 'sent', 'failed', 'skipped')`,
)
@Index('ix_email_deliveries_due', ['nextAttemptAt'], {
  where: `status = 'pending'`,
})
export class EmailDeliveryEntity {
  @PrimaryColumn('uuid')
  notificationId: string;

  @Column('text')
  status: EmailDeliveryStatus;

  /**
   * Whether it goes in the recipient's daily digest (`DigestSender`, due at
   * their digest hour) instead of on its own.
   */
  @Column('boolean', { default: false })
  digest: boolean;

  @Column('integer')
  attempts: number;

  /** When it's due; also the lease of a try in progress. */
  @Column('timestamptz')
  nextAttemptAt: Date;

  /** Why it failed or was skipped. */
  @Column('text', { nullable: true })
  reason: string | null;

  @Column('timestamptz', { nullable: true })
  sentAt: Date | null;

  @Column('timestamptz')
  createdAt: Date;

  @Column('timestamptz')
  updatedAt: Date;
}

/** Whether a type's notifications are pushed, when the user chose (`default` is no entry). */
export type PushDeliveryChoice = 'immediate' | 'off';

/** How a type's notifications are emailed, when the user chose (`default` is no entry). */
export type EmailDeliveryChoice = 'immediate' | 'digest' | 'off';

/**
 * A user's notification preferences in an organization
 * (docs/notifications.md, Preferences): how each type is emailed, and when
 * their daily digest goes out. No row: every type as Aether-os decides.
 */
@Entity('notification_preferences')
@Check(
  'ck_notification_preferences_digest_hour',
  'digest_hour BETWEEN 0 AND 23',
)
export class NotificationPreferenceEntity {
  @PrimaryColumn('uuid')
  organizationId: string;

  /** The user's Pistis `sub`. */
  @PrimaryColumn('text')
  userId: string;

  /** The types the user chose for; the rest are `default`. */
  @Column('jsonb')
  email: Partial<Record<NotificationType, EmailDeliveryChoice>>;

  /** Whether each type is pushed, when the user chose (../docs/push.md); the rest `default`. */
  @Column('jsonb', { default: {} })
  push: Partial<Record<NotificationType, PushDeliveryChoice>>;

  @Column('integer')
  digestHour: number;

  /** An IANA time zone. */
  @Column('text')
  timeZone: string;

  @Column('timestamptz')
  updatedAt: Date;
}

/**
 * The email that invites a person into an organization
 * (`../docs/invitations.md`, In Kerykes): to the invited address, which
 * isn't a user yet, so it has no inbox entry. Checked again before it goes
 * (the person still there, the invitation still pending and unexpired);
 * retried like notifications' emails.
 */
@Entity('invitation_emails')
@Check(
  'ck_invitation_emails_status',
  `status IN ('pending', 'sent', 'failed', 'skipped')`,
)
@Index('ix_invitation_emails_due', ['nextAttemptAt'], {
  where: `status = 'pending'`,
})
export class InvitationEmailEntity {
  /** Polis's invitation; one email per invitation. */
  @PrimaryColumn('uuid')
  invitationId: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid')
  personId: string;

  @Column('text')
  role: string;

  @Column('timestamptz')
  expiresAt: Date;

  @Column('text')
  status: EmailDeliveryStatus;

  @Column('integer')
  attempts: number;

  /** When it's due; also the lease of a try in progress. */
  @Column('timestamptz')
  nextAttemptAt: Date;

  /** Why it failed or was skipped. */
  @Column('text', { nullable: true })
  reason: string | null;

  @Column('timestamptz', { nullable: true })
  sentAt: Date | null;

  @Column('timestamptz')
  createdAt: Date;

  @Column('timestamptz')
  updatedAt: Date;
}
