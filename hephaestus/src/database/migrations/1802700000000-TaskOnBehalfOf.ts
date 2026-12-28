import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Whom a platform service asked for a task on behalf of (docs/routines.md). */
export class TaskOnBehalfOf1802700000000 implements MigrationInterface {
  name = 'TaskOnBehalfOf1802700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "on_behalf_of" text
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "on_behalf_of"
        `);
  }
}
