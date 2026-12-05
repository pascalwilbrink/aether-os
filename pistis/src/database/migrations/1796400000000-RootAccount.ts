import { MigrationInterface, QueryRunner } from 'typeorm';

/** The root account (CLAUDE.md, Root account): at most one row. */
export class RootAccount1796400000000 implements MigrationInterface {
  name = 'RootAccount1796400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "root_account" ("id" smallint NOT NULL, "login" text NOT NULL, "password_hash" text NOT NULL, "enabled" boolean NOT NULL, "configured_at" TIMESTAMP WITH TIME ZONE NOT NULL, "disabled_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "ck_root_account_single_row" CHECK ("id" = 1), CONSTRAINT "PK_root_account" PRIMARY KEY ("id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "root_account"`);
  }
}
