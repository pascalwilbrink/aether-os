import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The `suite.create-from-tasks` command that made a suite, once per command. */
export class SuiteSourceCommands1802300000000 implements MigrationInterface {
  name = 'SuiteSourceCommands1802300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "suites"
            ADD "source_command_id" uuid
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_suites_organization_id_source_command_id" ON "suites" ("organization_id", "source_command_id")
            WHERE source_command_id IS NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."uq_suites_organization_id_source_command_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "suites" DROP COLUMN "source_command_id"
        `);
  }
}
