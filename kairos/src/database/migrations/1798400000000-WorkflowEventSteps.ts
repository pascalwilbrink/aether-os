// Workflow steps that wait for one of the catalogue's events
// (docs/workflows.md, Waiting for an event).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkflowEventSteps1798400000000 implements MigrationInterface {
  name = 'WorkflowEventSteps1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" ADD "event" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" ADD "event_condition" jsonb`,
    );
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_step_runs_waiting_event" ON "workflow_step_runs" ("organization_id", "event")
            WHERE status = 'waiting' AND event IS NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."ix_workflow_step_runs_waiting_event"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" DROP COLUMN "event_condition"`,
    );
    await queryRunner.query(
      `ALTER TABLE "workflow_step_runs" DROP COLUMN "event"`,
    );
  }
}
