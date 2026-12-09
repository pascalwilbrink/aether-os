// Scheduled automations (docs/automations.md, Schedules): when each active
// schedule fires next, and an index to find the due ones.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AutomationSchedules1797400000000 implements MigrationInterface {
  name = 'AutomationSchedules1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "automations" ADD "next_fire_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_automations_next_fire_at" ON "automations" ("next_fire_at")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."ix_automations_next_fire_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "automations" DROP COLUMN "next_fire_at"
        `);
  }
}
