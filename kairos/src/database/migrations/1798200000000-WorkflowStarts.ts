// Workflow runs started by hand (no automation, the workflow's own service
// account) and by Ergon's work (the work item and its context), and task
// cancellations kept until their task is known (docs/workflows.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkflowStarts1798200000000 implements MigrationInterface {
  name = 'WorkflowStarts1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "workflows" ADD "service_account_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ALTER COLUMN "automation_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ALTER COLUMN "automation_run_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ADD "started_by" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ADD "work_item_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ADD "work_context" jsonb`,
    );
    await queryRunner.query(`
            CREATE TABLE "workflow_task_cancellations" (
                "task_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_97241a647567d99900c943ce7b1" PRIMARY KEY ("task_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_task_cancellations_created_at" ON "workflow_task_cancellations" ("created_at")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."ix_workflow_task_cancellations_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "workflow_task_cancellations"`);
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" DROP COLUMN "work_context"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" DROP COLUMN "work_item_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" DROP COLUMN "started_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ALTER COLUMN "automation_run_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ALTER COLUMN "automation_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflows" DROP COLUMN "service_account_id"`,
    );
  }
}
