import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Pushes waiting to be sent, and push choices in the preferences (../docs/push.md). */
export class PushDeliveries1803200000000 implements MigrationInterface {
  name = 'PushDeliveries1803200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "push_deliveries" (
                "notification_id" uuid NOT NULL,
                "status" text NOT NULL,
                "priority" text NOT NULL,
                "attempts" integer NOT NULL,
                "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "remaining" jsonb,
                "reason" text,
                "sent_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_push_deliveries_priority" CHECK (priority IN ('high', 'normal')),
                CONSTRAINT "ck_push_deliveries_status" CHECK (
                    status IN (
                        'pending',
                        'sent',
                        'failed',
                        'skipped',
                        'expired'
                    )
                ),
                CONSTRAINT "PK_f3d2045af28957113a714e49f94" PRIMARY KEY ("notification_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_push_deliveries_due" ON "push_deliveries" ("next_attempt_at")
            WHERE status = 'pending'
        `);
    await queryRunner.query(`
            ALTER TABLE "notification_preferences"
            ADD "push" jsonb NOT NULL DEFAULT '{}'
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
