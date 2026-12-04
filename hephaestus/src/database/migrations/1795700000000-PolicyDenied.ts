import type { MigrationInterface, QueryRunner } from 'typeorm';

const EXECUTION_REASONS = `'agent_failed', 'timeout', 'infrastructure', 'access_denied', 'interrupted', 'verification_failed'`;
const TASK_REASONS = `'agent_failed', 'verification_failed', 'rejected', 'timeout', 'budget_exceeded', 'infrastructure', 'subtask_failed', 'access_denied'`;

/** Executions and tasks fail `policy_denied` when policy (APS) denies a run. */
export class PolicyDenied1795700000000 implements MigrationInterface {
  name = 'PolicyDenied1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.reasons(
      queryRunner,
      `${EXECUTION_REASONS}, 'policy_denied'`,
      `${TASK_REASONS}, 'policy_denied'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.reasons(queryRunner, EXECUTION_REASONS, TASK_REASONS);
  }

  private async reasons(
    queryRunner: QueryRunner,
    executions: string,
    tasks: string,
  ): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "executions" DROP CONSTRAINT "ck_executions_failure_reason"
        `);
    await queryRunner.query(`
            ALTER TABLE "executions"
            ADD CONSTRAINT "ck_executions_failure_reason" CHECK (failure_reason IS NULL OR failure_reason IN (${executions}))
        `);
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP CONSTRAINT "ck_tasks_failure_reason"
        `);
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD CONSTRAINT "ck_tasks_failure_reason" CHECK (failure_reason IS NULL OR failure_reason IN (${tasks}))
        `);
  }
}
