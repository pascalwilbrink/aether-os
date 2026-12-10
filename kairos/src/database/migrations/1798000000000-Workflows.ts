// Workflows (docs/workflows.md): definitions, their versions, runs and the
// steps they ran, and the workflow run an automation run started.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class Workflows1798000000000 implements MigrationInterface {
  name = 'Workflows1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "workflow_runs" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "workflow_id" uuid NOT NULL,
                "workflow_version_id" uuid NOT NULL,
                "workflow_version_number" integer NOT NULL,
                "automation_id" uuid NOT NULL,
                "automation_run_id" uuid NOT NULL,
                "status" text NOT NULL,
                "current_step" text,
                "current_step_run_id" uuid,
                "service_account_id" uuid NOT NULL,
                "repository_link_id" uuid,
                "context" jsonb NOT NULL,
                "max_active_tasks" integer,
                "fields" jsonb NOT NULL,
                "from_issue" boolean NOT NULL,
                "results" jsonb NOT NULL,
                "step_count" integer NOT NULL,
                "wake_at" TIMESTAMP WITH TIME ZONE,
                "failure" jsonb,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "ended_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                CONSTRAINT "ck_workflow_runs_status" CHECK (
                    status IN ('running', 'succeeded', 'failed', 'cancelled')
                ),
                CONSTRAINT "PK_eea9f8d0a660b3f48114c313233" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_runs_wake_at" ON "workflow_runs" ("wake_at")
            WHERE status = 'running'
                AND wake_at IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_runs_workflow_id_created_at_id" ON "workflow_runs" ("workflow_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "workflow_step_runs" (
                "id" uuid NOT NULL,
                "run_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "sequence" integer NOT NULL,
                "key" text NOT NULL,
                "type" text NOT NULL,
                "status" text NOT NULL,
                "task_id" uuid,
                "result" jsonb,
                "wake_at" TIMESTAMP WITH TIME ZONE,
                "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "ended_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "ck_workflow_step_runs_status" CHECK (
                    status IN ('running', 'waiting', 'completed', 'cancelled')
                ),
                CONSTRAINT "PK_6f0af0283f7143e7f1ebe3f5137" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_step_runs_task_id" ON "workflow_step_runs" ("task_id")
            WHERE task_id IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_workflow_step_runs_run_id_sequence" ON "workflow_step_runs" ("run_id", "sequence")
        `);
    await queryRunner.query(`
            CREATE TABLE "workflow_versions" (
                "id" uuid NOT NULL,
                "workflow_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "number" integer NOT NULL,
                "status" text NOT NULL,
                "definition" jsonb NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                CONSTRAINT "ck_workflow_versions_status" CHECK (status IN ('draft', 'published', 'deprecated')),
                CONSTRAINT "PK_a84eb8dc6065f33ce4b1447955f" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflow_versions_workflow_id_created_at_id" ON "workflow_versions" ("workflow_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_workflow_versions_workflow_id_number" ON "workflow_versions" ("workflow_id", "number")
        `);
    await queryRunner.query(`
            CREATE TABLE "workflows" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "status" text NOT NULL,
                "published_version_id" uuid,
                "latest_version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "ck_workflows_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_5b5757cc1cd86268019fef52e0c" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_workflows_project_id_created_at_id" ON "workflows" ("project_id", "created_at", "id")
        `);
    await queryRunner.query(`
            ALTER TABLE "automation_runs"
            ADD "workflow_run_id" uuid
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "automation_runs" DROP COLUMN "workflow_run_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_workflows_project_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "workflows"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_workflow_versions_workflow_id_number"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_workflow_versions_workflow_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "workflow_versions"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_workflow_step_runs_run_id_sequence"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_workflow_step_runs_task_id"
        `);
    await queryRunner.query(`
            DROP TABLE "workflow_step_runs"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_workflow_runs_workflow_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_workflow_runs_wake_at"
        `);
    await queryRunner.query(`
            DROP TABLE "workflow_runs"
        `);
  }
}
