import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The files a routine's run may download (docs/routines.md, Inputs). */
export class RoutineRunInputs1803100000000 implements MigrationInterface {
  name = 'RoutineRunInputs1803100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "routine_runs"
            ADD "input_file_ids" jsonb NOT NULL DEFAULT '[]'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "routine_runs" DROP COLUMN "input_file_ids"
        `);
  }
}
