// A comparison's cases held out: made from a task a skill candidate was
// learned from (../docs/skill-evolution.md, Suite from tasks).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class HeldOutCases1802100000000 implements MigrationInterface {
  name = 'HeldOutCases1802100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evaluation_comparisons" ADD "held_out_case_keys" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evaluation_comparisons" DROP COLUMN "held_out_case_keys"`,
    );
  }
}
