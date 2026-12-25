import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Templates and starter kits (`catalog_items`) and their versions (`catalog_versions`). */
export class Catalog1798000000000 implements MigrationInterface {
  name = 'Catalog1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "catalog_items" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "name" text NOT NULL,
                "type" text,
                "display_name" text NOT NULL,
                "description" text NOT NULL,
                "category" text,
                "tags" text array NOT NULL,
                "status" text NOT NULL,
                "latest_version_id" uuid,
                "latest_version" text,
                "draft_version_id" uuid,
                "version" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_catalog_items_organization_id_kind_name" UNIQUE ("organization_id", "kind", "name"),
                CONSTRAINT "ck_catalog_items_type" CHECK (
                    (
                        kind = 'template'
                        AND type IN ('resource', 'files')
                    )
                    OR (
                        kind = 'starter_kit'
                        AND type IS NULL
                    )
                ),
                CONSTRAINT "ck_catalog_items_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "ck_catalog_items_kind" CHECK (kind IN ('template', 'starter_kit')),
                CONSTRAINT "PK_dd1c29828c10a599d894b9b6535" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_catalog_items_organization_id_kind_created_at_id" ON "catalog_items" ("organization_id", "kind", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "catalog_versions" (
                "id" uuid NOT NULL,
                "item_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "version" text NOT NULL,
                "status" text NOT NULL,
                "manifest" jsonb NOT NULL,
                "parameters_schema" jsonb NOT NULL,
                "files" jsonb NOT NULL,
                "package_file_id" uuid NOT NULL,
                "package_sha256" text NOT NULL,
                "package_size_bytes" integer NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_by" text,
                "published_at" TIMESTAMP WITH TIME ZONE,
                "deprecated_at" TIMESTAMP WITH TIME ZONE,
                "revision" integer NOT NULL,
                CONSTRAINT "uq_catalog_versions_item_id_version" UNIQUE ("item_id", "version"),
                CONSTRAINT "ck_catalog_versions_status" CHECK (status IN ('draft', 'published', 'deprecated')),
                CONSTRAINT "ck_catalog_versions_kind" CHECK (kind IN ('template', 'starter_kit')),
                CONSTRAINT "PK_ad7a534a58d859ceb3e9c9a9b5c" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_catalog_versions_item_id_created_at_id" ON "catalog_versions" ("item_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_catalog_versions_item_id_draft" ON "catalog_versions" ("item_id")
            WHERE status = 'draft'
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
