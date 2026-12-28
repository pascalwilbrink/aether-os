import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A draft's trial (../docs/skill-evolution.md, Trial versions): who opened
 * it and when, and when it closed; all null for a version never opened.
 */
export class AgentVersionTrials1802100000000 implements MigrationInterface {
  name = 'AgentVersionTrials1802100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_versions" ADD "trial_opened_by" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_versions" ADD "trial_opened_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_versions" ADD "trial_closed_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_versions" DROP COLUMN "trial_closed_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_versions" DROP COLUMN "trial_opened_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_versions" DROP COLUMN "trial_opened_by"`,
    );
  }
}
