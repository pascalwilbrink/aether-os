// What each outcome's task cost, read from Pylon after it finished
// (CLAUDE.md, Agent outcomes; ../docs/outcomes.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class OutcomeCosts1801800000000 implements MigrationInterface {
  name = 'OutcomeCosts1801800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "task_outcomes" ADD "cost_usd" numeric(18,6), ADD "cost_checked_at" TIMESTAMP WITH TIME ZONE`,
    );
    // The outcomes whose cost is still to read, oldest first.
    await queryRunner.query(
      `CREATE INDEX "ix_task_outcomes_cost_pending" ON "task_outcomes" ("finished_at") WHERE "status" IS NOT NULL AND "cost_checked_at" IS NULL`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
