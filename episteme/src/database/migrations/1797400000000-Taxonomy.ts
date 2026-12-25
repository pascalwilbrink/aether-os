import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ACTIONS = `'resource_created', 'resource_updated', 'scopes_changed', 'stewards_changed', 'resource_archived', 'resource_deleted', 'version_created', 'version_edited', 'version_submitted', 'version_withdrawn', 'version_approved', 'version_rejected', 'changes_requested', 'version_published', 'version_superseded', 'review_schedule_changed', 'review_due', 'review_confirmed', 'resource_expired', 'resource_superseded', 'relationship_added', 'relationship_removed', 'attachment_added', 'attachment_removed'`;
const NEW_ACTIONS = `${OLD_ACTIONS}, 'reindex_requested'`;

/**
 * The organization's taxonomy (categories and metadata schemas per
 * knowledge type), a resource's category and metadata, and re-indexing on
 * request in the audit.
 */
export class Taxonomy1797400000000 implements MigrationInterface {
  name = 'Taxonomy1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "knowledge_categories" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "parent_id" uuid,
                "name" text NOT NULL,
                "description" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_f375eb3a44a662e21f05797e554" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_categories_organization_parent" ON "knowledge_categories" ("organization_id", "parent_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_knowledge_categories_sibling_name" ON "knowledge_categories" (
                "organization_id",
                COALESCE("parent_id", '00000000-0000-0000-0000-000000000000'::uuid),
                lower("name")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "knowledge_type_schemas" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "knowledge_type" text NOT NULL,
                "fields" jsonb NOT NULL,
                "updated_by" jsonb NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "uq_knowledge_type_schemas_type" UNIQUE ("organization_id", "knowledge_type"),
                CONSTRAINT "PK_3ba92beb96d107eaa33fdec8bf0" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ADD "category_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ADD "metadata" jsonb NOT NULL DEFAULT '{}'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_resources_category_id" ON "knowledge_resources" ("category_id")
            WHERE category_id IS NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" DROP CONSTRAINT "ck_knowledge_audit_action"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" ADD CONSTRAINT "ck_knowledge_audit_action" CHECK (action IN (${NEW_ACTIONS}))
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "knowledge_audit" WHERE action NOT IN (${OLD_ACTIONS})
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" DROP CONSTRAINT "ck_knowledge_audit_action"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" ADD CONSTRAINT "ck_knowledge_audit_action" CHECK (action IN (${OLD_ACTIONS}))
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_resources_category_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "metadata"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "category_id"
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_type_schemas"
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_categories"
        `);
  }
}
