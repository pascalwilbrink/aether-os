// A task's reviewing agent, and what it said on each execution
// (docs/agent-reviews.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentReviews1799500000000 implements MigrationInterface {
  name = 'AgentReviews1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "review_agent" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "executions" ADD "agent_reviews" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "executions" DROP COLUMN "agent_reviews"`,
    );
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "review_agent"`);
  }
}
