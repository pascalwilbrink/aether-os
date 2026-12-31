import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Whether an Episteme item's resource is restricted (an access list in Episteme). */
export class EpistemeRestricted1797600000000 implements MigrationInterface {
  name = 'EpistemeRestricted1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "knowledge_items" ADD "episteme_restricted" boolean NOT NULL DEFAULT false
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "knowledge_items" DROP COLUMN "episteme_restricted"
        `);
  }
}
