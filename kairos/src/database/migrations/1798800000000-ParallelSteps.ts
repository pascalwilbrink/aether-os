// Parallel steps in workflows (docs/workflows.md, Running steps in parallel):
// a step run knows the parallel step's run and branch it's in, a parallel
// step its branches, and due waits are found by step, since a run can wait
// in several branches at once.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ParallelSteps1798800000000 implements MigrationInterface {
  name = 'ParallelSteps1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" ADD "parent_step_run_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" ADD "branch" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" ADD "branches" jsonb`,
    );
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_step_runs_wake_at" ON "workflow_step_runs" ("wake_at")
            WHERE status = 'waiting' AND wake_at IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_step_runs_parent_step_run_id" ON "workflow_step_runs" ("parent_step_run_id")
            WHERE parent_step_run_id IS NOT NULL
        `);
    await queryRunner.query(`DROP INDEX "public"."ix_workflow_runs_wake_at"`);
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" DROP COLUMN "wake_at"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "workflow_runs" ADD "wake_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`
            UPDATE "workflow_runs" run SET "wake_at" = step."wake_at"
            FROM "workflow_step_runs" step
            WHERE step."id" = run."current_step_run_id" AND step."status" = 'waiting'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_runs_wake_at" ON "workflow_runs" ("wake_at")
            WHERE status = 'running' AND wake_at IS NOT NULL
        `);
    await queryRunner.query(
      `DROP INDEX "public"."ix_workflow_step_runs_parent_step_run_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."ix_workflow_step_runs_wake_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" DROP COLUMN "branches"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" DROP COLUMN "branch"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" DROP COLUMN "parent_step_run_id"`,
    );
  }
}
