// Agent outcomes: one row per task, folded from Hephaestus's events
// (CLAUDE.md, Agent outcomes; ../docs/outcomes.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskOutcomes1801600000000 implements MigrationInterface {
  name = 'TaskOutcomes1801600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "task_outcomes" (
      "task_id" uuid NOT NULL,
      "organization_id" uuid NOT NULL,
      "project_id" uuid NOT NULL,
      "top_level_task_id" uuid,
      "parent_task_id" uuid,
      "agent_id" uuid,
      "agent_version_id" uuid,
      "task_template_id" uuid,
      "task_template_version" integer,
      "origin" text,
      "created_at" TIMESTAMP WITH TIME ZONE,
      "status" text,
      "failure_reason" text,
      "cancelled_by" text,
      "finished_at" TIMESTAMP WITH TIME ZONE,
      "executions" integer,
      "paused_seconds" integer NOT NULL DEFAULT 0,
      "review_wait_seconds" integer NOT NULL DEFAULT 0,
      "outcome_recorded_at" TIMESTAMP WITH TIME ZONE,
      "verification_rounds" integer NOT NULL DEFAULT 0,
      "first_verified_at" TIMESTAMP WITH TIME ZONE,
      "first_round_passed" boolean,
      "checked" boolean NOT NULL DEFAULT false,
      "agent_review_rounds" integer NOT NULL DEFAULT 0,
      "agent_review_blocking_findings" integer NOT NULL DEFAULT 0,
      "approvals" integer NOT NULL DEFAULT 0,
      "rejections" integer NOT NULL DEFAULT 0,
      "changes_requested" integer NOT NULL DEFAULT 0,
      "review" text NOT NULL DEFAULT 'none',
      "delivery" text NOT NULL DEFAULT 'none',
      "delivery_at" TIMESTAMP WITH TIME ZONE,
      "judge_score" double precision,
      "feedback_good" integer NOT NULL DEFAULT 0,
      "feedback_bad" integer NOT NULL DEFAULT 0,
      "skills" jsonb NOT NULL DEFAULT '[]',
      "knowledge" jsonb NOT NULL DEFAULT '[]',
      "version" integer NOT NULL DEFAULT 1,
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      CONSTRAINT "ck_task_outcomes_status" CHECK (status IS NULL OR status IN ('succeeded', 'failed', 'cancelled')),
      CONSTRAINT "ck_task_outcomes_origin" CHECK (origin IS NULL OR origin IN ('person', 'automation', 'subtask', 'evaluation')),
      CONSTRAINT "ck_task_outcomes_review" CHECK (review IN ('none', 'approved', 'approved_after_changes', 'rejected')),
      CONSTRAINT "ck_task_outcomes_delivery" CHECK (delivery IN ('none', 'pull_request_open', 'merged', 'closed_unmerged')),
      CONSTRAINT "PK_task_outcomes" PRIMARY KEY ("task_id")
    )`);
    await queryRunner.query(
      `CREATE INDEX "ix_task_outcomes_org_version_finished" ON "task_outcomes" ("organization_id", "agent_version_id", "finished_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_task_outcomes_org_agent_finished" ON "task_outcomes" ("organization_id", "agent_id", "finished_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_task_outcomes_project_finished_task" ON "task_outcomes" ("project_id", "finished_at", "task_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_task_outcomes_updated_at" ON "task_outcomes" ("updated_at")`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
