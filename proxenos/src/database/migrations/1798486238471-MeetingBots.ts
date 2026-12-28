import { MigrationInterface, QueryRunner } from 'typeorm';

export class MeetingBots1798486238471 implements MigrationInterface {
  name = 'MeetingBots1798486238471';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "meeting_bots" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "bot_id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "provider" text NOT NULL,
                "provider_bot_id" text NOT NULL,
                "status" text NOT NULL,
                "code" text,
                "sub_code" text,
                "status_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "ck_meeting_bots_status" CHECK (
                    status IN (
                        'requested',
                        'joining',
                        'waiting_room',
                        'in_call',
                        'call_ended',
                        'done',
                        'failed'
                    )
                ),
                CONSTRAINT "PK_e881330b32d4786ce9953c57d25" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_meeting_bots_provider_bot_id" ON "meeting_bots" ("provider", "provider_bot_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_meeting_bots_bot_id" ON "meeting_bots" ("bot_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "recall_connections" (
                "organization_id" uuid NOT NULL,
                "region" text NOT NULL,
                "key_hint" text NOT NULL,
                "connected_by" text NOT NULL,
                "connected_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_c2faa8dd448c35006326a4ddeb7" PRIMARY KEY ("organization_id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "recall_deliveries" (
                "organization_id" uuid NOT NULL,
                "delivery_id" text NOT NULL,
                "event" text NOT NULL,
                "received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_f6809c63a64ad2e0a9f6289d7db" PRIMARY KEY ("organization_id", "delivery_id")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "recall_deliveries"
        `);
    await queryRunner.query(`
            DROP TABLE "recall_connections"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_meeting_bots_bot_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_meeting_bots_provider_bot_id"
        `);
    await queryRunner.query(`
            DROP TABLE "meeting_bots"
        `);
  }
}
