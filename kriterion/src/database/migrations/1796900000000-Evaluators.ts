// Evaluators, their versions and judgements (CLAUDE.md, Decisions).
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Evaluators1796900000000 implements MigrationInterface {
  name = 'Evaluators1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "evaluator_versions" (
                "id" uuid NOT NULL,
                "evaluator_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "version" integer NOT NULL,
                "status" text NOT NULL,
                "rubric" text NOT NULL,
                "model" jsonb NOT NULL,
                "pass_threshold" double precision NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "uq_evaluator_versions_evaluator_id_version" UNIQUE ("evaluator_id", "version"),
                CONSTRAINT "ck_evaluator_versions_pass_threshold" CHECK (
                    pass_threshold >= 0
                    AND pass_threshold <= 1
                ),
                CONSTRAINT "ck_evaluator_versions_version" CHECK (version >= 1),
                CONSTRAINT "ck_evaluator_versions_status" CHECK (status IN ('draft', 'published', 'deprecated')),
                CONSTRAINT "PK_6cf2ecc5c630c09900c04993c89" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_evaluator_versions_evaluator_id_version_id" ON "evaluator_versions" ("evaluator_id", "version", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "evaluators" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "status" text NOT NULL,
                "published_version_id" uuid,
                "version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_evaluators_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_2fb9e59726008443c9c8aafcd12" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_evaluators_organization_id_created_at_id" ON "evaluators" ("organization_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "judgements" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "task_id" uuid NOT NULL,
                "execution_id" uuid NOT NULL,
                "round" integer NOT NULL,
                "criterion_key" text NOT NULL,
                "evaluator_id" uuid NOT NULL,
                "evaluator_version_id" uuid NOT NULL,
                "idempotency_key" text NOT NULL,
                "threshold" double precision NOT NULL,
                "score" double precision NOT NULL,
                "passed" boolean NOT NULL,
                "reasoning" text NOT NULL,
                "model" jsonb NOT NULL,
                "input_tokens" integer,
                "output_tokens" integer,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_judgements_organization_id_idempotency_key" UNIQUE ("organization_id", "idempotency_key"),
                CONSTRAINT "ck_judgements_threshold" CHECK (
                    threshold >= 0
                    AND threshold <= 1
                ),
                CONSTRAINT "ck_judgements_score" CHECK (
                    score >= 0
                    AND score <= 1
                ),
                CONSTRAINT "PK_7ba5a452e0f781f85794caac188" PRIMARY KEY ("id")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "judgements"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_evaluators_organization_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "evaluators"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_evaluator_versions_evaluator_id_version_id"
        `);
    await queryRunner.query(`
            DROP TABLE "evaluator_versions"
        `);
  }
}
