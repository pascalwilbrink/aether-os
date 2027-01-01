import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Artifacts a task starts from (docs/tasks.md, Inputs from dependencies). */
export class TaskInputArtifacts1803000000000 implements MigrationInterface {
  name = 'TaskInputArtifacts1803000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "input_artifacts" jsonb NOT NULL DEFAULT '[]'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "input_artifacts"
        `);
  }
}
