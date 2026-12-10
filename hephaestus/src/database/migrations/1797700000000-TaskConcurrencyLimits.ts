// A concurrency group and its limit on top-level tasks (docs/tasks.md,
// Concurrency: Kairos's per-automation limit).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskConcurrencyLimits1797700000000 implements MigrationInterface {
  name = 'TaskConcurrencyLimits1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "concurrency_group" text`);
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD "concurrency_max_active" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "ck_tasks_concurrency_limit" CHECK ((concurrency_group IS NULL) = (concurrency_max_active IS NULL) AND (concurrency_max_active IS NULL OR concurrency_max_active BETWEEN 1 AND 100))`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_tasks_project_id_concurrency_group" ON "tasks" ("project_id", "concurrency_group") WHERE concurrency_group IS NOT NULL`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
