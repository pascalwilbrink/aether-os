import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Skill candidates by hand (../docs/skill-evolution.md, step 3): the
 * organization's settings, candidates and their revisions, the comparisons
 * Kriterion runs for them, the suites skills and agents are evaluated on,
 * and skill versions' status and provenance.
 */
export class SkillCandidates1802200000000 implements MigrationInterface {
  name = 'SkillCandidates1802200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "skill_evolution_settings" (
                "organization_id" uuid NOT NULL,
                "enabled" boolean NOT NULL,
                "project_id" uuid,
                "service_account_id" uuid,
                "bar" text NOT NULL,
                "repetitions" integer NOT NULL,
                "max_evaluation_cost_usd" text,
                "max_revisions" integer NOT NULL,
                "updated_by" text NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_skill_evolution_settings_bar" CHECK (bar IN ('no_regression', 'improvement')),
                CONSTRAINT "PK_skill_evolution_settings" PRIMARY KEY ("organization_id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "skill_candidates" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "skill_id" uuid,
                "name" text NOT NULL,
                "base_version" integer,
                "agent_id" uuid NOT NULL,
                "status" text NOT NULL,
                "latest_revision" integer NOT NULL,
                "skill_version" integer,
                "drafted_agent_version_ids" jsonb NOT NULL,
                "version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_skill_candidates_status" CHECK (status IN ('check_failed', 'evaluating', 'ready', 'below_bar', 'changes_requested', 'approved', 'rejected', 'withdrawn')),
                CONSTRAINT "PK_skill_candidates" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_skill_candidates_organization_id_created_at_id" ON "skill_candidates" ("organization_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "skill_candidate_revisions" (
                "id" uuid NOT NULL,
                "candidate_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "revision" integer NOT NULL,
                "description" text NOT NULL,
                "rationale" text NOT NULL,
                "files" jsonb NOT NULL,
                "file_count" integer NOT NULL,
                "size_bytes" integer NOT NULL,
                "checks" jsonb NOT NULL,
                "trial_agent_version_id" uuid,
                "evaluation" jsonb NOT NULL,
                "review" jsonb,
                "source" jsonb NOT NULL,
                "proposed_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_skill_candidate_revisions_candidate_id_revision" UNIQUE ("candidate_id", "revision"),
                CONSTRAINT "PK_skill_candidate_revisions" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "skill_candidate_comparisons" (
                "id" uuid NOT NULL,
                "candidate_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "revision" integer NOT NULL,
                "role" text NOT NULL,
                "suite_id" uuid NOT NULL,
                "comparison_id" uuid,
                "status" text NOT NULL,
                "verdicts" jsonb,
                "code" text,
                "message" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_skill_candidate_comparisons_role" CHECK (role IN ('target', 'regression')),
                CONSTRAINT "ck_skill_candidate_comparisons_status" CHECK (status IN ('requested', 'running', 'completed', 'cancelled', 'rejected')),
                CONSTRAINT "PK_skill_candidate_comparisons" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_skill_candidate_comparisons_candidate_id_revision" ON "skill_candidate_comparisons" ("candidate_id", "revision")
        `);
    await queryRunner.query(
      `ALTER TABLE "skills" ADD "evaluation_suite_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" ADD "regression_suite_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" ADD "status" text NOT NULL DEFAULT 'published'`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" ADD CONSTRAINT "ck_skill_versions_status" CHECK (status IN ('published', 'deprecated'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" ADD "provenance" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" ADD "deprecated_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "skill_versions" DROP COLUMN "deprecated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" DROP COLUMN "provenance"`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" DROP CONSTRAINT "ck_skill_versions_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "skill_versions" DROP COLUMN "status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" DROP COLUMN "regression_suite_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "skills" DROP COLUMN "evaluation_suite_id"`,
    );
    await queryRunner.query(`DROP TABLE "skill_candidate_comparisons"`);
    await queryRunner.query(`DROP TABLE "skill_candidate_revisions"`);
    await queryRunner.query(`DROP TABLE "skill_candidates"`);
    await queryRunner.query(`DROP TABLE "skill_evolution_settings"`);
  }
}
