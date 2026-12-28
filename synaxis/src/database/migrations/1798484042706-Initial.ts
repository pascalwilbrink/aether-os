// Synaxis's schema: meetings, their participants, channels and stream
// changes, the organizations' meeting settings (../../../docs/synaxis.md),
// and Krepis's outbox, inbox, access changes and rate-limit windows.
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Initial1798484042706 implements MigrationInterface {
  name = 'Initial1798484042706';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "access_changes" (
                "organization_id" uuid NOT NULL,
                "sub" text NOT NULL,
                "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_383f45957d4b916456cb4d9cfed" PRIMARY KEY ("organization_id", "sub")
            )
        `);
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
            CREATE TABLE "rate_limit_windows" (
                "key" text NOT NULL,
                "window_start" TIMESTAMP WITH TIME ZONE NOT NULL,
                "count" integer NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_9417b505596cea358b6bb991dd3" PRIMARY KEY ("key")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_rate_limit_windows_expires_at" ON "rate_limit_windows" ("expires_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "meeting_changes" (
                "id" BIGSERIAL NOT NULL,
                "meeting_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "meeting" jsonb NOT NULL,
                "at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_3dc6fc93c6ec10c2539c80978bd" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_changes_at" ON "meeting_changes" ("at")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_changes_meeting" ON "meeting_changes" ("meeting_id", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "meeting_participants" (
                "id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "person_id" uuid,
                "subject" text,
                "display_name" text NOT NULL,
                "email" text,
                "agent_id" uuid,
                "council_id" uuid,
                "role" text NOT NULL,
                "status" text NOT NULL,
                "first_joined_at" TIMESTAMP WITH TIME ZONE,
                "last_left_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_994ee66a92de655fb478c038980" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_participants_subject" ON "meeting_participants" ("subject")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_participants_meeting" ON "meeting_participants" ("meeting_id", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "meetings" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "scope_id" uuid NOT NULL,
                "department_id" uuid,
                "team_id" uuid,
                "title" text NOT NULL,
                "description" text,
                "purpose" text,
                "status" text NOT NULL,
                "scheduled_start" TIMESTAMP WITH TIME ZONE,
                "scheduled_end" TIMESTAMP WITH TIME ZONE,
                "time_zone" text,
                "sort_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "started_at" TIMESTAMP WITH TIME ZONE,
                "ended_at" TIMESTAMP WITH TIME ZONE,
                "organizer_id" text NOT NULL,
                "agenda" jsonb NOT NULL,
                "context" jsonb NOT NULL,
                "retention" text NOT NULL,
                "idempotency_key" text,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_aa73be861afa77eb4ed31f3ed57" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_meetings_idempotency_key" ON "meetings" ("organization_id", "idempotency_key")
            WHERE "idempotency_key" IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meetings_scope" ON "meetings" ("organization_id", "scope_id", "sort_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "meeting_channels" (
                "id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "medium" text NOT NULL,
                "status" text NOT NULL,
                "url" text,
                "platform" text,
                "session_id" uuid,
                "started_at" TIMESTAMP WITH TIME ZONE,
                "ended_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_286ba1feb84c5d533636b07a54b" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_channels_meeting" ON "meeting_channels" ("meeting_id", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "meeting_settings" (
                "organization_id" uuid NOT NULL,
                "max_retention" text NOT NULL,
                "external_participants" boolean NOT NULL,
                "bot_name" text NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_f01fe9e919e7bcc6e2592d5f9ae" PRIMARY KEY ("organization_id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_participants"
            ADD CONSTRAINT "FK_4d2e803caeb25541cc89f2efa5b" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD CONSTRAINT "FK_13375760124c250024cb8b140ab" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP CONSTRAINT "FK_13375760124c250024cb8b140ab"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_participants" DROP CONSTRAINT "FK_4d2e803caeb25541cc89f2efa5b"
        `);
    await queryRunner.query(`
            DROP TABLE "meeting_settings"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meeting_channels_meeting"
        `);
    await queryRunner.query(`
            DROP TABLE "meeting_channels"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meetings_scope"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ux_meetings_idempotency_key"
        `);
    await queryRunner.query(`
            DROP TABLE "meetings"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meeting_participants_meeting"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meeting_participants_subject"
        `);
    await queryRunner.query(`
            DROP TABLE "meeting_participants"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meeting_changes_meeting"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_meeting_changes_at"
        `);
    await queryRunner.query(`
            DROP TABLE "meeting_changes"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_rate_limit_windows_expires_at"
        `);
    await queryRunner.query(`
            DROP TABLE "rate_limit_windows"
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
    await queryRunner.query(`
            DROP TABLE "access_changes"
        `);
  }
}
