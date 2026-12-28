import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A skill candidate waiting for review (Agora, docs/skill-evolution.md), for the owners and admins. */
export class SkillCandidateNotifications1802200000000 implements MigrationInterface {
  name = 'SkillCandidateNotifications1802200000000';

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
                        'knowledge_expired',
                        'knowledge_indexing_failed',
                        'plan_application_stopped',
                        'catalog_share_offered',
                        'person_account_deleted',
                        'organization_deletion_requested',
                        'agent_regression',
                        'skill_candidate_ready'
                    )
                )
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
