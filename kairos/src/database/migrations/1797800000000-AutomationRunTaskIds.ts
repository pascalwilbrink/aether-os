// Finding the run that started a task (docs/automations.md, Task outcomes).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AutomationRunTaskIds1797800000000 implements MigrationInterface {
  name = 'AutomationRunTaskIds1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "ix_automation_runs_task_id" ON "automation_runs" ("task_id") WHERE task_id IS NOT NULL`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
