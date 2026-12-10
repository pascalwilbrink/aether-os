// Cancelling evaluations, and their cost from Pylon with an optional limit
// (CLAUDE.md, Evaluations).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class EvaluationCancelAndCost1797500000000 implements MigrationInterface {
  name = 'EvaluationCancelAndCost1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "max_cost_usd" numeric(15,6)`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "cost_usd" numeric(15,6)`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "cost_checked_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "cancel_reason" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "cancelled_by" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD "cancelled_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" DROP CONSTRAINT "ck_evaluations_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD CONSTRAINT "ck_evaluations_status" CHECK (status IN ('running', 'completed', 'cancelled'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluations" ADD CONSTRAINT "ck_evaluations_cancel_reason" CHECK (cancel_reason IS NULL OR cancel_reason IN ('requested', 'cost_limit'))`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
