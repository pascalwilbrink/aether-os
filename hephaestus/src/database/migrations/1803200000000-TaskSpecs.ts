import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The spec a task implements (docs/tasks.md, Spec-driven development). */
export class TaskSpecs1803200000000 implements MigrationInterface {
  name = 'TaskSpecs1803200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "spec" jsonb
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "spec"
        `);
  }
}
