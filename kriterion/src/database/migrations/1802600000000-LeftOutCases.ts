import type { MigrationInterface, QueryRunner } from 'typeorm';

/** An evaluation's cases that use another project's repository or files. */
export class LeftOutCases1802600000000 implements MigrationInterface {
  name = 'LeftOutCases1802600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "evaluations"
            ADD "left_out_case_keys" jsonb NOT NULL DEFAULT '[]'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "evaluations" DROP COLUMN "left_out_case_keys"
        `);
  }
}
