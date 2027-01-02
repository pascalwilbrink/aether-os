import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A predefined plan's `task_plan` artifact has no execution (docs/tasks.md). */
export class PredefinedPlans1803300000000 implements MigrationInterface {
  name = 'PredefinedPlans1803300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "artifacts" ALTER COLUMN "execution_id" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "artifacts" ALTER COLUMN "execution_id" SET NOT NULL`,
    );
  }
}
