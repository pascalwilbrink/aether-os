// Task plans (docs/tasks.md, Task plans): `task_plan` artifacts, and the
// plan a planning task waits on.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskPlans1798500000000 implements MigrationInterface {
  name = 'TaskPlans1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "plan" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "artifacts" DROP CONSTRAINT "ck_artifacts_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "artifacts" ADD CONSTRAINT "ck_artifacts_kind" CHECK (kind IN ('text', 'json', 'verification', 'pull_request', 'file', 'task_plan'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "artifacts" DROP CONSTRAINT "ck_artifacts_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "artifacts" ADD CONSTRAINT "ck_artifacts_kind" CHECK (kind IN ('text', 'json', 'verification', 'pull_request', 'file'))`,
    );
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "plan"`);
  }
}
