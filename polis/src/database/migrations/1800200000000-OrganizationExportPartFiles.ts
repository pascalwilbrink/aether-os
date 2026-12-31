import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A part's other zips: Loculus's file bytes (docs/export.md, step 3). */
export class OrganizationExportPartFiles1800200000000 implements MigrationInterface {
  name = 'OrganizationExportPartFiles1800200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_export_parts" ADD "files" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_export_parts" DROP COLUMN "files"`,
    );
  }
}
