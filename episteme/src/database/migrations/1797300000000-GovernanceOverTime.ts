import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ACTIONS = `'resource_created', 'resource_updated', 'scopes_changed', 'stewards_changed', 'resource_archived', 'resource_deleted', 'version_created', 'version_edited', 'version_submitted', 'version_withdrawn', 'version_approved', 'version_rejected', 'changes_requested', 'version_published', 'version_superseded'`;
const NEW_ACTIONS = `${OLD_ACTIONS}, 'review_schedule_changed', 'review_due', 'review_confirmed', 'resource_expired', 'resource_superseded', 'relationship_added', 'relationship_removed', 'attachment_added', 'attachment_removed'`;

/**
 * Governance over time: review schedules and expiry, supersession,
 * relationships between resources, and attachments (kept in Loculus).
 */
export class GovernanceOverTime1797300000000 implements MigrationInterface {
  name = 'GovernanceOverTime1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "knowledge_attachments" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "resource_id" uuid NOT NULL,
                "version_id" uuid NOT NULL,
                "file_id" uuid NOT NULL,
                "file_name" text NOT NULL,
                "content_type" text NOT NULL,
                "size_bytes" integer NOT NULL,
                "sha256" character(64) NOT NULL,
                "status" text NOT NULL,
                "created_by" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_knowledge_attachments_status" CHECK (status IN ('pending', 'ready')),
                CONSTRAINT "PK_42cd119c7291281126325c8d277" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_attachments_file_id" ON "knowledge_attachments" ("file_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_attachments_version_id" ON "knowledge_attachments" ("version_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "knowledge_relationships" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "from_resource_id" uuid NOT NULL,
                "to_resource_id" uuid NOT NULL,
                "to_version_id" uuid,
                "type" text NOT NULL,
                "created_by" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_knowledge_relationships_not_self" CHECK (from_resource_id <> to_resource_id),
                CONSTRAINT "ck_knowledge_relationships_type" CHECK (
                    type IN (
                        'related_to',
                        'depends_on',
                        'supersedes',
                        'implements',
                        'describes',
                        'references',
                        'part_of',
                        'derived_from'
                    )
                ),
                CONSTRAINT "PK_0bbcc68e0e3d2762aeae40e6aaa" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_relationships_to_resource_id" ON "knowledge_relationships" ("to_resource_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_knowledge_relationships_link" ON "knowledge_relationships" ("from_resource_id", "to_resource_id", "type")
        `);
    await queryRunner.query(`
            CREATE TABLE "knowledge_file_deletions" (
                "file_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "attempts" integer NOT NULL,
                "last_error" text,
                "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_5831e337efea3f8cfb964ea1d50" PRIMARY KEY ("file_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_file_deletions_next_attempt_at" ON "knowledge_file_deletions" ("next_attempt_at")
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources"
            ADD "review_interval_days" integer
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources"
            ADD "review_due_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources"
            ADD "last_reviewed_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources"
            ADD "expires_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources"
            ADD "superseded_by" uuid
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_resources_expires_at" ON "knowledge_resources" ("expires_at")
            WHERE status IN ('active', 'under_review')
                AND expires_at IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_resources_review_due_at" ON "knowledge_resources" ("review_due_at")
            WHERE status = 'active'
                AND review_due_at IS NOT NULL
        `);
    // A publication is a review: what's published was last reviewed then.
    await queryRunner.query(`
            UPDATE "knowledge_resources" SET "last_reviewed_at" = "published_at"
            WHERE "published_at" IS NOT NULL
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
            DROP INDEX "public"."ix_knowledge_resources_review_due_at"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_resources_expires_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "superseded_by"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "expires_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "last_reviewed_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "review_due_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "review_interval_days"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_file_deletions_next_attempt_at"
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_file_deletions"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_knowledge_relationships_link"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_relationships_to_resource_id"
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_relationships"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_attachments_version_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_attachments_file_id"
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_attachments"
        `);
  }
}
