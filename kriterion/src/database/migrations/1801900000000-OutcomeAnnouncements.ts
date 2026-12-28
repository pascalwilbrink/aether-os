// Outcomes Hephaestus announced whole, the backfill (CLAUDE.md, Agent
// outcomes; ../docs/outcomes.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class OutcomeAnnouncements1801900000000 implements MigrationInterface {
  name = 'OutcomeAnnouncements1801900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "task_outcomes" ADD "announced_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
