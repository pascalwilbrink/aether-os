import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Erased accounts (`docs/deletion.md`): a user may be `deleted`, a
 * tombstone with when it happened.
 */
export class UserDeletion1799400000000 implements MigrationInterface {
  name = 'UserDeletion1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "ck_users_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "ck_users_status" CHECK (status IN ('active', 'disabled', 'deleted'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "deleted_at"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "ck_users_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "ck_users_status" CHECK (status IN ('active', 'disabled'))`,
    );
  }
}
