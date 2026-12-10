import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A Kairos workflow waiting at an approval step (`workflow_approval_requested`). */
export class WorkflowApprovalNotifications1798100000000 implements MigrationInterface {
  name = 'WorkflowApprovalNotifications1798100000000';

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
                        'workflow_approval_requested'
                    )
                )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "email_deliveries" WHERE "notification_id" IN (
                SELECT "id" FROM "notifications" WHERE "type" = 'workflow_approval_requested'
            )
        `);
    await queryRunner.query(`
            DELETE FROM "notifications" WHERE "type" = 'workflow_approval_requested'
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
                        'work_review_requested'
                    )
                )
        `);
  }
}
