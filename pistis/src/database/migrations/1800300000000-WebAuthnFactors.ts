import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Passkeys and security keys as second factors (`docs/mfa.md`, step 3):
 * WebAuthn credentials in `user_factors` beside authenticator apps.
 */
export class WebAuthnFactors1800300000000 implements MigrationInterface {
  name = 'WebAuthnFactors1800300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_factors" DROP CONSTRAINT "ck_user_factors_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ALTER COLUMN "secret_ciphertext" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ALTER COLUMN "key_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD "credential_id" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD "public_key" bytea`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD "sign_count" bigint`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD "transports" text array`,
    );
    await queryRunner.query(`ALTER TABLE "user_factors" ADD "aaguid" text`);
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD "backed_up" boolean`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_user_factors_credential_id" ON "user_factors" ("credential_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD CONSTRAINT "ck_user_factors_kind" CHECK (kind IN ('totp', 'webauthn'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "user_factors" WHERE kind = 'webauthn'`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" DROP CONSTRAINT "ck_user_factors_kind"`,
    );
    await queryRunner.query(`DROP INDEX "uq_user_factors_credential_id"`);
    for (const column of [
      'backed_up',
      'aaguid',
      'transports',
      'sign_count',
      'public_key',
      'credential_id',
    ]) {
      await queryRunner.query(
        `ALTER TABLE "user_factors" DROP COLUMN "${column}"`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "user_factors" ALTER COLUMN "key_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ALTER COLUMN "secret_ciphertext" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_factors" ADD CONSTRAINT "ck_user_factors_kind" CHECK (kind IN ('totp'))`,
    );
  }
}
