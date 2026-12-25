import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Users' notification preferences, and emails waiting for a daily digest. */
export class NotificationPreferences1798500000000 implements MigrationInterface {
  name = 'NotificationPreferences1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "notification_preferences" (
                "organization_id" uuid NOT NULL,
                "user_id" text NOT NULL,
                "email" jsonb NOT NULL,
                "digest_hour" integer NOT NULL,
                "time_zone" text NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_notification_preferences_digest_hour" CHECK (
                    digest_hour BETWEEN 0 AND 23
                ),
                CONSTRAINT "PK_b4a1769ffa9a46339e55d9607ea" PRIMARY KEY ("organization_id", "user_id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "email_deliveries"
            ADD "digest" boolean NOT NULL DEFAULT false
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
