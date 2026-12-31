import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Exporting organizations (`docs/export.md`): the exports, each service's
 * part, and the files to delete from Loculus once an export stops.
 */
export class OrganizationExports1800100000000 implements MigrationInterface {
  name = 'OrganizationExports1800100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "organization_exports" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "status" text NOT NULL,
                "requested_by" text NOT NULL,
                "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "idempotency_key" text NOT NULL,
                "ready_at" TIMESTAMP WITH TIME ZONE,
                "failed_at" TIMESTAMP WITH TIME ZONE,
                "expires_at" TIMESTAMP WITH TIME ZONE,
                "failure_reason" text,
                "manifest_file_id" uuid,
                "manifest_sha256" text,
                "manifest_size_bytes" bigint,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL DEFAULT '1',
                CONSTRAINT "uq_organization_exports_organization_id_idempotency_key" UNIQUE ("organization_id", "idempotency_key"),
                CONSTRAINT "ck_organization_exports_status" CHECK (
                    "status" IN (
                        'requested',
                        'ready',
                        'failed',
                        'expired',
                        'cancelled'
                    )
                ),
                CONSTRAINT "PK_76934e8e723c70a59263620198b" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_organization_exports_status" ON "organization_exports" ("status")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_organization_exports_organization_id_requested_at_id" ON "organization_exports" ("organization_id", "requested_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "organization_export_parts" (
                "export_id" uuid NOT NULL,
                "service" text NOT NULL,
                "organization_id" uuid NOT NULL,
                "status" text NOT NULL,
                "file_id" uuid,
                "file_name" text,
                "sha256" text,
                "size_bytes" bigint,
                "tables" jsonb NOT NULL DEFAULT '[]',
                "reason" text,
                "reported_at" TIMESTAMP WITH TIME ZONE,
                "claimed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "ck_organization_export_parts_status" CHECK ("status" IN ('pending', 'completed', 'failed')),
                CONSTRAINT "PK_5dc84b97363d3d0d1922c87353d" PRIMARY KEY ("export_id", "service")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "organization_export_file_deletions" (
                "file_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "queued_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "attempts" integer NOT NULL DEFAULT '0',
                "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_8d733d934b5c29c2555d9ba8427" PRIMARY KEY ("file_id")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "organization_export_file_deletions"`);
    await queryRunner.query(`DROP TABLE "organization_export_parts"`);
    await queryRunner.query(`DROP TABLE "organization_exports"`);
  }
}
