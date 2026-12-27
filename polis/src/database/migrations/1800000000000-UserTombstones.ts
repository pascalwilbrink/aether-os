import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Erased users in Polis's copy (`docs/deletion.md`): `deleted`, with their
 * name and address cleared, so a late event can't bring them back.
 */
export class UserTombstones1800000000000 implements MigrationInterface {
  name = 'UserTombstones1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "ck_users_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "ck_users_status" CHECK (status IN ('active', 'disabled', 'deleted'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "ck_users_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "ck_users_status" CHECK (status IN ('active', 'disabled'))`,
    );
  }
}
