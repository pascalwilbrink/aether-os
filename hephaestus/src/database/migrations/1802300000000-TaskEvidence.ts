import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The finished tasks a skill curator's task learns from (`evidence`). */
export class TaskEvidence1802300000000 implements MigrationInterface {
  name = 'TaskEvidence1802300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
            ADD "evidence_task_ids" jsonb
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks" DROP COLUMN "evidence_task_ids"
        `);
  }
}
