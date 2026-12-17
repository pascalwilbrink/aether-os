// A subtask of a task's plan failed back to the planning task's agent
// (docs/tasks.md, Subtask failure).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskPlanFailures1799000000000 implements MigrationInterface {
  name = 'TaskPlanFailures1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "plan_failure" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "plan_failure"`);
  }
}
