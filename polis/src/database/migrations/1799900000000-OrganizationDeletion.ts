import { MigrationInterface, QueryRunner } from 'typeorm';

/** Deleting organizations (docs/deletion.md): their deletion, and each service's purge. */
export class OrganizationDeletion1799900000000 implements MigrationInterface {
  name = 'OrganizationDeletion1799900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "organizations"
                ADD "deletion_requested_at" TIMESTAMP WITH TIME ZONE,
                ADD "deletion_requested_by" text,
                ADD "delete_after" TIMESTAMP WITH TIME ZONE,
                ADD "deleted_at" TIMESTAMP WITH TIME ZONE,
                ADD "purged_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations" DROP CONSTRAINT "ck_organizations_status"
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations" ADD CONSTRAINT "ck_organizations_status"
                CHECK (status IN ('active', 'suspended', 'deleting', 'deleted'))
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_organizations_deleting" ON "organizations" ("delete_after")
                WHERE status = 'deleting'
        `);
    await queryRunner.query(`
            CREATE TABLE "organization_purges" (
                "organization_id" uuid NOT NULL,
                "service" text NOT NULL,
                "purged_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "deleted_rows" integer NOT NULL,
                CONSTRAINT "pk_organization_purges" PRIMARY KEY ("organization_id", "service")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "organization_purges"`);
    await queryRunner.query(`DROP INDEX "ix_organizations_deleting"`);
    await queryRunner.query(`
            ALTER TABLE "organizations" DROP CONSTRAINT "ck_organizations_status"
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations" ADD CONSTRAINT "ck_organizations_status"
                CHECK (status IN ('active', 'suspended'))
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations"
                DROP COLUMN "deletion_requested_at",
                DROP COLUMN "deletion_requested_by",
                DROP COLUMN "delete_after",
                DROP COLUMN "deleted_at",
                DROP COLUMN "purged_at"
        `);
  }
}
