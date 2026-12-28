// Evaluation comparisons: two evaluations of one suite version, a baseline
// and a candidate agent version, judged case by case
// (../docs/skill-evolution.md, A paired comparison).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class EvaluationComparisons1802000000000 implements MigrationInterface {
  name = 'EvaluationComparisons1802000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "evaluation_comparisons" (
        "id" uuid NOT NULL,
        "organization_id" uuid NOT NULL,
        "project_id" uuid NOT NULL,
        "suite_id" uuid NOT NULL,
        "suite_version_id" uuid NOT NULL,
        "suite_version" integer NOT NULL,
        "agent_id" uuid NOT NULL,
        "baseline_agent_version_id" uuid NOT NULL,
        "candidate_agent_version_id" uuid NOT NULL,
        "baseline_evaluation_id" uuid NOT NULL,
        "candidate_evaluation_id" uuid NOT NULL,
        "service_account_id" uuid NOT NULL,
        "repetitions" integer NOT NULL,
        "status" text NOT NULL,
        "verdicts" jsonb,
        "max_cost_usd" numeric(15,6),
        "idempotency_key" text NOT NULL,
        "created_by" text NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "completed_at" TIMESTAMP WITH TIME ZONE,
        "cancel_reason" text,
        "cancelled_by" text,
        "cancelled_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_evaluation_comparisons" PRIMARY KEY ("id"),
        CONSTRAINT "uq_evaluation_comparisons_organization_id_idempotency_key" UNIQUE ("organization_id", "idempotency_key"),
        CONSTRAINT "ck_evaluation_comparisons_status" CHECK (status IN ('running', 'completed', 'cancelled')),
        CONSTRAINT "ck_evaluation_comparisons_cancel_reason" CHECK (cancel_reason IS NULL OR cancel_reason IN ('requested', 'cost_limit'))
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_evaluation_comparisons_project_id_created_at_id" ON "evaluation_comparisons" ("project_id", "created_at", "id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "comparison_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_evaluations_comparison_id" ON "evaluations" ("comparison_id")`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
