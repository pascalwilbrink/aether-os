// Policy sets and their versions (CLAUDE.md, Decisions).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class PolicySets1796100000000 implements MigrationInterface {
  name = 'PolicySets1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "policy_set_versions" (
                "id" uuid NOT NULL,
                "policy_set_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "version" integer NOT NULL,
                "status" text NOT NULL,
                "modules" jsonb NOT NULL,
                "params" jsonb NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "uq_policy_set_versions_policy_set_id_version" UNIQUE ("policy_set_id", "version"),
                CONSTRAINT "ck_policy_set_versions_version" CHECK (version >= 1),
                CONSTRAINT "ck_policy_set_versions_status" CHECK (status IN ('draft', 'published', 'deprecated')),
                CONSTRAINT "PK_c405baced61175e889554a71298" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_policy_set_versions_status" ON "policy_set_versions" ("status")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_policy_set_versions_policy_set_id_version_id" ON "policy_set_versions" ("policy_set_id", "version", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "policy_sets" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "scope" text NOT NULL,
                "project_id" uuid,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "status" text NOT NULL,
                "published_version_id" uuid,
                "version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_policy_sets_scope" CHECK (
                    (
                        scope = 'project'
                        AND project_id IS NOT NULL
                    )
                    OR (
                        scope IN ('organization', 'agent')
                        AND project_id IS NULL
                    )
                ),
                CONSTRAINT "ck_policy_sets_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_fe335c44f3ffa74d2d6a19dc92b" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_policy_sets_project_id_created_at_id" ON "policy_sets" ("project_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_policy_sets_organization_id_created_at_id" ON "policy_sets" ("organization_id", "created_at", "id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."ix_policy_sets_organization_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_policy_sets_project_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP TABLE "policy_sets"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_policy_set_versions_policy_set_id_version_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_policy_set_versions_status"
        `);
    await queryRunner.query(`
            DROP TABLE "policy_set_versions"
        `);
  }
}
