// Why an artifact needed approval: the task's review kinds, policy (Themis's
// `approval` point), or both (docs/tasks.md, What needs approval). Earlier
// artifacts get none recorded.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ArtifactApprovalRequirements1796700000000 implements MigrationInterface {
  name = 'ArtifactApprovalRequirements1796700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "artifacts"
            ADD "approval_required_by" jsonb NOT NULL DEFAULT '[]'
        `);
    await queryRunner.query(`
            ALTER TABLE "artifacts"
            ALTER COLUMN "approval_required_by" DROP DEFAULT
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "artifacts" DROP COLUMN "approval_required_by"
        `);
  }
}
