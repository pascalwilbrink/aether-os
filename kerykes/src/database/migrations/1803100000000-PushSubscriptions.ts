import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Push subscriptions: where each person's phones get notifications (../docs/push.md). */
export class PushSubscriptions1803100000000 implements MigrationInterface {
  name = 'PushSubscriptions1803100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "push_subscriptions" (
                "id" uuid NOT NULL,
                "user_id" text NOT NULL,
                "installation_id" uuid NOT NULL,
                "platform" text NOT NULL,
                "token" text NOT NULL,
                "app_version" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_push_subscriptions_platform" CHECK (platform IN ('android')),
                CONSTRAINT "PK_757fc8f00c34f66832668dc2e53" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_push_subscriptions_last_seen_at" ON "push_subscriptions" ("last_seen_at")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_push_subscriptions_token" ON "push_subscriptions" ("token")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_push_subscriptions_user_id_created_at_id" ON "push_subscriptions" ("user_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_push_subscriptions_installation_id" ON "push_subscriptions" ("installation_id")
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
