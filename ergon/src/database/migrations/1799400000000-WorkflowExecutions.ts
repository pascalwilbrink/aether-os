import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Kairos's workflow runs as executions of work (ergon/CLAUDE.md, WorkExecution). */
export class WorkflowExecutions1799400000000 implements MigrationInterface {
  name = 'WorkflowExecutions1799400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "work_executions"
            ADD "executor" text NOT NULL DEFAULT 'agent'
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "executor" DROP DEFAULT
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ADD "workflow_run_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ADD "workflow_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ADD "workflow_version_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "task_id" DROP NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "agent_id" DROP NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "agent_version_id" DROP NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" RENAME COLUMN "task_version" TO "source_version"
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_executions_workflow_run_id" ON "work_executions" ("workflow_run_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions"
            ADD CONSTRAINT "ck_work_executions_executor" CHECK (executor IN ('agent', 'workflow'))
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions"
            ADD CONSTRAINT "ck_work_executions_reference" CHECK ((executor = 'agent' AND task_id IS NOT NULL AND agent_id IS NOT NULL AND agent_version_id IS NOT NULL AND workflow_run_id IS NULL) OR (executor = 'workflow' AND workflow_run_id IS NOT NULL AND task_id IS NULL))
        `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "work_executions" WHERE "executor" = 'workflow'
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP CONSTRAINT "ck_work_executions_reference"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP CONSTRAINT "ck_work_executions_executor"
        `);
    await queryRunner.query(`
            DROP INDEX "ux_work_executions_workflow_run_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" RENAME COLUMN "source_version" TO "task_version"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "agent_version_id" SET NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "agent_id" SET NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" ALTER COLUMN "task_id" SET NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP COLUMN "workflow_version_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP COLUMN "workflow_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP COLUMN "workflow_run_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_executions" DROP COLUMN "executor"
        `);
  }
}
