// Tasks' scaffolds (../docs/archeion.md, Scaffolds on tasks): pinned on the
// task, what each execution wrote, and the `scaffold_failed` reason.
import { MigrationInterface, QueryRunner } from 'typeorm';

const EXECUTION_REASONS = `'agent_failed', 'timeout', 'infrastructure', 'access_denied', 'interrupted', 'verification_failed', 'policy_denied', 'scaffold_failed'`;
const TASK_REASONS = `'agent_failed', 'verification_failed', 'rejected', 'timeout', 'budget_exceeded', 'infrastructure', 'subtask_failed', 'access_denied', 'policy_denied', 'scaffold_failed'`;

export class TaskScaffolds1801000000000 implements MigrationInterface {
  name = 'TaskScaffolds1801000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "scaffold" jsonb`);
    await queryRunner.query(`ALTER TABLE "executions" ADD "scaffold" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "executions" DROP CONSTRAINT "ck_executions_failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "executions" ADD CONSTRAINT "ck_executions_failure_reason" CHECK (failure_reason IS NULL OR failure_reason IN (${EXECUTION_REASONS}))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" DROP CONSTRAINT "ck_tasks_failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "ck_tasks_failure_reason" CHECK (failure_reason IS NULL OR failure_reason IN (${TASK_REASONS}))`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
