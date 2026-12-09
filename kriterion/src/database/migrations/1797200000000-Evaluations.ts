// Offline evaluations: suites, their versions, evaluations and their
// results (CLAUDE.md, Offline evaluations).
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Evaluations1797200000000 implements MigrationInterface {
  name = 'Evaluations1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "suite_versions" (
                "id" uuid NOT NULL,
                "suite_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "version" integer NOT NULL,
                "cases" jsonb NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_suite_versions_suite_id_version" UNIQUE ("suite_id", "version"),
                CONSTRAINT "ck_suite_versions_version" CHECK (version >= 1),
                CONSTRAINT "PK_673a7302f20d587ecc8033ff4c8" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_suite_versions_suite_id_version_id" ON "suite_versions" ("suite_id", "version", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "suites" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "status" text NOT NULL,
                "latest_version" integer NOT NULL,
                "version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_suites_latest_version" CHECK (latest_version >= 0),
                CONSTRAINT "ck_suites_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_3fe1681f30af8076c8e91e69d5d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_suites_organization_id_created_at_id" ON "suites" ("organization_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "evaluation_results" (
                "id" uuid NOT NULL,
                "evaluation_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "ordinal" integer NOT NULL,
                "case_key" text NOT NULL,
                "repetition" integer NOT NULL,
                "status" text NOT NULL,
                "task_id" uuid,
                "failure_reason" text,
                "rejection" jsonb,
                "rounds" integer NOT NULL,
                "first_round_passed" boolean,
                "judge_score" double precision,
                "finished_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "ck_evaluation_results_status" CHECK (
                    status IN (
                        'pending',
                        'running',
                        'succeeded',
                        'failed',
                        'cancelled',
                        'rejected',
                        'awaiting_review'
                    )
                ),
                CONSTRAINT "PK_c621da2265b8bed07a44a5d5fa6" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_evaluation_results_task_id" ON "evaluation_results" ("task_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_evaluation_results_evaluation_id_ordinal_id" ON "evaluation_results" ("evaluation_id", "ordinal", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "evaluations" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "suite_id" uuid NOT NULL,
                "suite_version_id" uuid NOT NULL,
                "suite_version" integer NOT NULL,
                "agent_id" uuid NOT NULL,
                "agent_version_id" uuid NOT NULL,
                "service_account_id" uuid NOT NULL,
                "repetitions" integer NOT NULL,
                "status" text NOT NULL,
                "summary" jsonb NOT NULL,
                "idempotency_key" text NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "uq_evaluations_organization_id_idempotency_key" UNIQUE ("organization_id", "idempotency_key"),
                CONSTRAINT "ck_evaluations_repetitions" CHECK (
                    repetitions >= 1
                    AND repetitions <= 5
                ),
                CONSTRAINT "ck_evaluations_status" CHECK (status IN ('running', 'completed')),
                CONSTRAINT "PK_f683b433eba0e6dae7e19b29e29" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_evaluations_project_id_created_at_id" ON "evaluations" ("project_id", "created_at", "id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."ix_evaluations_project_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "evaluations"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_evaluation_results_evaluation_id_ordinal_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_evaluation_results_task_id"
        `);
    await queryRunner.query(`
            DROP TABLE "evaluation_results"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_suites_organization_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "suites"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_suite_versions_suite_id_version_id"
        `);
    await queryRunner.query(`
            DROP TABLE "suite_versions"
        `);
  }
}
