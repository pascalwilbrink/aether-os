import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The outbox and the inbox (Krepis's events), and the onboardings. */
export class Initial1795900000000 implements MigrationInterface {
  name = 'Initial1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "outbox" (
                "id" uuid NOT NULL,
                "exchange" text NOT NULL,
                "routing_key" text NOT NULL,
                "message" jsonb NOT NULL,
                "headers" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                "attempts" integer NOT NULL,
                "last_error" text,
                CONSTRAINT "PK_340ab539f309f03bdaa14aa7649" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_outbox_unpublished_created_at" ON "outbox" ("created_at", "id")
            WHERE published_at IS NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "inbox" (
                "event_id" uuid NOT NULL,
                "source" text NOT NULL,
                "event_type" text NOT NULL,
                "received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_9b85eb4cab41c7c6023b1e579d0" PRIMARY KEY ("event_id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "onboardings" (
                "id" uuid NOT NULL,
                "user_sub" text NOT NULL,
                "status" text NOT NULL,
                "organization_id" uuid,
                "steps" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                CONSTRAINT "ck_onboardings_status" CHECK (
                    status IN ('in_progress', 'completed', 'abandoned')
                ),
                CONSTRAINT "PK_f062ffd56f2690a957e54bab976" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_onboardings_user_in_progress" ON "onboardings" ("user_sub")
            WHERE status = 'in_progress'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_onboardings_user_created_at_id" ON "onboardings" ("user_sub", "created_at", "id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."ix_onboardings_user_created_at_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ux_onboardings_user_in_progress"
        `);
    await queryRunner.query(`
            DROP TABLE "onboardings"
        `);
    await queryRunner.query(`
            DROP TABLE "inbox"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_outbox_unpublished_created_at"
        `);
    await queryRunner.query(`
            DROP TABLE "outbox"
        `);
  }
}
