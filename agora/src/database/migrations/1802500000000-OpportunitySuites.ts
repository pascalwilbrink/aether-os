import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An opportunity's target suite (../docs/skill-evolution.md, Signals): the
 * `suite.create-from-tasks` command sent to Kriterion and the suite it made.
 */
export class OpportunitySuites1802500000000 implements MigrationInterface {
  name = 'OpportunitySuites1802500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "skill_extractions"
            ADD "target_suite_command_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions"
            ADD "target_suite_id" uuid
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_skill_extractions_target_suite_command_id" ON "skill_extractions" ("target_suite_command_id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."ix_skill_extractions_target_suite_command_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions" DROP COLUMN "target_suite_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "skill_extractions" DROP COLUMN "target_suite_command_id"
        `);
  }
}
