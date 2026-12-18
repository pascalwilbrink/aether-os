import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Whether a user's address is verified, carried on their events
 * (`emailVerified`) for Polis's invitations. Existing users start
 * unverified; their next identity change or `POST /v1/users/announce`
 * after a sign-in brings it up to date.
 */
export class UserEmailVerified1797600000000 implements MigrationInterface {
  name = 'UserEmailVerified1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "email_verified" boolean NOT NULL DEFAULT false`,
    );
    // Users whose address a linked identity already verified.
    await queryRunner.query(
      `UPDATE "users" u SET "email_verified" = true
        WHERE u."email" IS NOT NULL AND EXISTS (
          SELECT 1 FROM "user_providers" p
           WHERE p."user_id" = u."id" AND p."email_verified"
             AND lower(trim(p."email")) = lower(trim(u."email")))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "email_verified"`);
  }
}
