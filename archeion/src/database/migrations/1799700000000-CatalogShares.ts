import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Templates and starter kits offered to other organizations (`catalog_shares`). */
export class CatalogShares1799700000000 implements MigrationInterface {
  name = 'CatalogShares1799700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "catalog_shares" (
                "id" uuid NOT NULL,
                "item_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "name" text NOT NULL,
                "owner_organization_id" uuid NOT NULL,
                "owner_organization_name" text NOT NULL,
                "organization_id" uuid NOT NULL,
                "organization_name" text NOT NULL,
                "status" text NOT NULL,
                "offered_by" text NOT NULL,
                "offered_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "decided_by" text,
                "decided_at" TIMESTAMP WITH TIME ZONE,
                "revoked_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_catalog_shares_item_id_organization_id" UNIQUE ("item_id", "organization_id"),
                CONSTRAINT "ck_catalog_shares_status" CHECK (
                    status IN ('offered', 'accepted', 'declined', 'revoked')
                ),
                CONSTRAINT "ck_catalog_shares_kind" CHECK (kind IN ('template', 'starter_kit')),
                CONSTRAINT "PK_907682c8302f2514a5f4da589cd" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_catalog_shares_item_id_created_at_id" ON "catalog_shares" ("item_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_catalog_shares_organization_id_created_at_id" ON "catalog_shares" ("organization_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_catalog_shares_accepted_name" ON "catalog_shares" ("organization_id", "kind", "name")
            WHERE status = 'accepted'
        `);
  }

  public async down(): Promise<void> {}
}
