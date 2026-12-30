import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ACTIONS = `'resource_created', 'resource_updated', 'scopes_changed', 'stewards_changed', 'resource_archived', 'resource_deleted', 'version_created', 'version_edited', 'version_submitted', 'version_withdrawn', 'version_approved', 'version_rejected', 'changes_requested', 'version_published', 'version_superseded', 'review_schedule_changed', 'review_due', 'review_confirmed', 'resource_expired', 'resource_superseded', 'relationship_added', 'relationship_removed', 'attachment_added', 'attachment_removed', 'reindex_requested'`;
const NEW_ACTIONS = `'resource_created', 'resource_updated', 'scopes_changed', 'stewards_changed', 'access_changed', 'resource_archived', 'resource_deleted', 'version_created', 'version_edited', 'version_submitted', 'version_withdrawn', 'version_approved', 'version_rejected', 'changes_requested', 'version_published', 'version_superseded', 'review_schedule_changed', 'review_due', 'review_confirmed', 'resource_expired', 'resource_superseded', 'relationship_added', 'relationship_removed', 'attachment_added', 'attachment_removed', 'reindex_requested'`;

/**
 * Restricted resources (an access list, and the audience kept for the
 * lists' filter), the approvals a review needs, and each knowledge type's
 * review rules.
 */
export class RestrictionsAndReviewRules1797500000000 implements MigrationInterface {
  name = 'RestrictionsAndReviewRules1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ADD "access" jsonb NOT NULL DEFAULT '{"mode": "organization", "persons": [], "teams": [], "departments": [], "serviceAccounts": []}'
        `);
    // Existing resources are open to the organization; new ones say so themselves.
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ALTER COLUMN "access" DROP DEFAULT
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ADD "restricted" boolean NOT NULL DEFAULT false
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" ADD "audience" text array NOT NULL DEFAULT '{}'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_resources_audience" ON "knowledge_resources" USING gin ("audience")
            WHERE restricted
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_reviews" ADD "approvals_required" integer NOT NULL DEFAULT 1
        `);
    await queryRunner.query(`
            CREATE TABLE "knowledge_review_rules" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "knowledge_type" text NOT NULL,
                "approvals_required" integer NOT NULL,
                "author_may_approve" boolean NOT NULL,
                "agents_may_draft" boolean NOT NULL,
                "updated_by" jsonb NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "uq_knowledge_review_rules_type" UNIQUE ("organization_id", "knowledge_type"),
                CONSTRAINT "ck_knowledge_review_rules_approvals" CHECK (approvals_required BETWEEN 0 AND 3),
                CONSTRAINT "PK_4bc43fc20d12f46e41e71dab729" PRIMARY KEY ("id")
            )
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
            DELETE FROM "knowledge_audit" WHERE action = 'access_changed'
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" DROP CONSTRAINT "ck_knowledge_audit_action"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_audit" ADD CONSTRAINT "ck_knowledge_audit_action" CHECK (action IN (${OLD_ACTIONS}))
        `);
    await queryRunner.query(`
            DROP TABLE "knowledge_review_rules"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_reviews" DROP COLUMN "approvals_required"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_knowledge_resources_audience"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "audience"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "restricted"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_resources" DROP COLUMN "access"
        `);
  }
}
