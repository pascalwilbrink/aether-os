import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A replay's commit (`TaskRepository.baseCommit`, docs/skill-evolution.md). */
export class TaskReplays1802600000000 implements MigrationInterface {
  name = 'TaskReplays1802600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "repository_base_commit" text
        `);
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "repository_start_commit" text
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "repository_start_commit"
        `);
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "repository_base_commit"
        `);
  }
}
