// A task's own calls (`?taskId=`, `groupBy=task`: Kriterion's agent
// outcomes, ../docs/outcomes.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ModelCallTasks1801800000000 implements MigrationInterface {
  name = 'ModelCallTasks1801800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "ix_model_calls_task_id" ON "model_calls" ("task_id")`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
