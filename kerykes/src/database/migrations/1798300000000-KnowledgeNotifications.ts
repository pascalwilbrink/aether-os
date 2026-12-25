import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Episteme's reviews due and expired resources, for their owners. */
export class KnowledgeNotifications1798300000000 implements MigrationInterface {
  name = 'KnowledgeNotifications1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
                        'invitation_expired',
                        'knowledge_review_due',
                        'knowledge_expired'
                    )
                )
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
