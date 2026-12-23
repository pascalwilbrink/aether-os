import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Single-use links Pistis emails to password users: verifying their address
 * and resetting their password (`EmailTokenEntity`). Only the token's
 * SHA-256 is stored.
 */
export class EmailTokens1798200000000 implements MigrationInterface {
  name = 'EmailTokens1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "email_tokens" ("id" uuid NOT NULL, "user_id" uuid NOT NULL, "purpose" text NOT NULL, "token_hash" text NOT NULL, "email" text NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "used_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "pk_email_tokens" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_email_tokens_token_hash" ON "email_tokens" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_email_tokens_user_id_purpose" ON "email_tokens" ("user_id", "purpose")`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_tokens" ADD CONSTRAINT "fk_email_tokens_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "email_tokens"`);
  }
}
