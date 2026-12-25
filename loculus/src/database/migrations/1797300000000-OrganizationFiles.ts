import { MigrationInterface, QueryRunner } from 'typeorm';

/** The organization's own files, outside any project (Episteme's attachments). */
export class OrganizationFiles1797300000000 implements MigrationInterface {
  name = 'OrganizationFiles1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "project_id" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "files" WHERE "project_id" IS NULL`);
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "project_id" SET NOT NULL`,
    );
  }
}
