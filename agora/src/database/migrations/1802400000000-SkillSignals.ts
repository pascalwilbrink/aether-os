import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Extractions started by Kriterion's signals (../docs/skill-evolution.md,
 * Signals): which signals, how many a week, and below what a struggling
 * skill is improved.
 */
export class SkillSignals1802400000000 implements MigrationInterface {
  name = 'SkillSignals1802400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings"
            ADD "extract_from" jsonb NOT NULL DEFAULT '[]'
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings"
            ADD "max_extractions_per_week" integer NOT NULL DEFAULT '3'
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings"
            ADD "struggling_below" double precision NOT NULL DEFAULT '0.5'
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions" DROP CONSTRAINT "ck_skill_extractions_reason"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions"
            ADD CONSTRAINT "ck_skill_extractions_reason" CHECK (reason IN ('person', 'revision', 'opportunity', 'struggling'))
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "skill_extractions" DROP CONSTRAINT "ck_skill_extractions_reason"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions"
            ADD CONSTRAINT "ck_skill_extractions_reason" CHECK (reason IN ('person', 'revision'))
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings" DROP COLUMN "struggling_below"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings" DROP COLUMN "max_extractions_per_week"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings" DROP COLUMN "extract_from"
        `);
  }
}
