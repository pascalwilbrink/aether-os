import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invitations (`../docs/invitations.md`): the email to an invited address
 * (`invitation_emails`, one per Polis invitation), and the inviter's
 * notifications when it's accepted or expires.
 */
export class InvitationEmails1798200000000 implements MigrationInterface {
  name = 'InvitationEmails1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "invitation_emails" (
                "invitation_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "person_id" uuid NOT NULL,
                "role" text NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "status" text NOT NULL,
                "attempts" integer NOT NULL,
                "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "reason" text,
                "sent_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_invitation_emails_status" CHECK (
                    status IN ('pending', 'sent', 'failed', 'skipped')
                ),
                CONSTRAINT "PK_38ad8c1b16de60d0ebf91586a24" PRIMARY KEY ("invitation_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_invitation_emails_due" ON "invitation_emails" ("next_attempt_at")
            WHERE status = 'pending'
        `);
    await queryRunner.query(`
            ALTER TABLE "notifications" DROP CONSTRAINT "ck_notifications_type"
        `);
    await queryRunner.query(`
            ALTER TABLE "notifications"
            ADD CONSTRAINT "ck_notifications_type" CHECK (
                    type IN (
                        'review_requested',
                        'task_failed',
                        'task_succeeded',
                        'task_paused',
                        'budget_threshold',
                        'membership_granted',
                        'plan_review_requested',
                        'work_assigned',
                        'work_review_requested',
                        'workflow_approval_requested',
                        'invitation_accepted',
                        'invitation_expired'
                    )
                )
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
