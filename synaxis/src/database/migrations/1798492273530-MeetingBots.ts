import { MigrationInterface, QueryRunner } from 'typeorm';

export class MeetingBots1798492273530 implements MigrationInterface {
  name = 'MeetingBots1798492273530';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "bots" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "channel_id" uuid NOT NULL,
                "purpose" text NOT NULL,
                "capabilities" text array NOT NULL,
                "display_name" text NOT NULL,
                "provider" text,
                "provider_bot_id" text,
                "status" text NOT NULL,
                "failure" jsonb,
                "status_since" TIMESTAMP WITH TIME ZONE NOT NULL,
                "next_attempt_at" TIMESTAMP WITH TIME ZONE,
                "attempts" integer NOT NULL DEFAULT '0',
                "dispatch_deadline" TIMESTAMP WITH TIME ZONE NOT NULL,
                "status_checked" boolean NOT NULL DEFAULT false,
                "leave_requested_at" TIMESTAMP WITH TIME ZONE,
                "leave_sent_at" TIMESTAMP WITH TIME ZONE,
                "media_status" text NOT NULL DEFAULT 'none',
                "next_media_at" TIMESTAMP WITH TIME ZONE,
                "media_attempts" integer NOT NULL DEFAULT '0',
                "idempotency_key" text NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_8b1b0180229dec2cbfdf5e776e4" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_bots_media_due" ON "bots" ("next_media_at")
            WHERE media_status IN ('pending', 'collecting')
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_bots_due" ON "bots" ("next_attempt_at")
            WHERE status IN (
                    'requested',
                    'dispatching',
                    'joining',
                    'waiting_room',
                    'in_call'
                )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_bots_notes_per_channel" ON "bots" ("channel_id")
            WHERE purpose = 'notes'
                AND status IN (
                    'requested',
                    'dispatching',
                    'joining',
                    'waiting_room',
                    'in_call'
                )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_bots_provider" ON "bots" ("provider", "provider_bot_id")
            WHERE provider_bot_id IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_bots_idempotency" ON "bots" ("organization_id", "idempotency_key")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_bots_meeting" ON "bots" ("meeting_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "attendance" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "channel_id" uuid NOT NULL,
                "bot_id" uuid,
                "participant_id" uuid,
                "speaker_key" text NOT NULL,
                "name" text NOT NULL,
                "action" text NOT NULL,
                "at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_ee0ffe42c1f1a01e72b725c0cb2" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_attendance_meeting" ON "attendance" ("meeting_id", "at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "recordings" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "channel_id" uuid NOT NULL,
                "bot_id" uuid,
                "medium" text NOT NULL,
                "format" text,
                "provider" text NOT NULL,
                "status" text NOT NULL,
                "failure" text,
                "file_id" uuid,
                "size_bytes" bigint,
                "sha256" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_8c3247d5ee4551d59bb2115a484" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_recordings_bot_medium" ON "recordings" ("bot_id", "medium")
            WHERE bot_id IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_recordings_meeting" ON "recordings" ("meeting_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "transcript_speakers" (
                "transcript_id" uuid NOT NULL,
                "speaker_key" text NOT NULL,
                "label" text NOT NULL,
                "email" text,
                "participant_id" uuid,
                "mapped_by" text,
                CONSTRAINT "PK_fd6ac34c87d32211d80bb85853c" PRIMARY KEY ("transcript_id", "speaker_key")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "transcripts" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "meeting_id" uuid NOT NULL,
                "channel_id" uuid NOT NULL,
                "bot_id" uuid,
                "kind" text NOT NULL,
                "provider" text NOT NULL,
                "language" text,
                "status" text NOT NULL,
                "current" boolean NOT NULL DEFAULT false,
                "segment_count" integer NOT NULL DEFAULT '0',
                "file_id" uuid,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_40c75f89c1fc953cd33e702247d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_transcripts_bot" ON "transcripts" ("bot_id", "kind")
            WHERE bot_id IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_transcripts_current" ON "transcripts" ("channel_id")
            WHERE kind = 'final'
                AND current
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_transcripts_meeting" ON "transcripts" ("meeting_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "transcript_segments" (
                "transcript_id" uuid NOT NULL,
                "ordinal" integer NOT NULL,
                "speaker_key" text,
                "start_ms" integer NOT NULL,
                "end_ms" integer NOT NULL,
                "text" text NOT NULL,
                CONSTRAINT "PK_9866076fe259ab9062fba1b3f00" PRIMARY KEY ("transcript_id", "ordinal")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "bots"
            ADD CONSTRAINT "FK_f83b746965baaca40e74702aaa8" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "attendance"
            ADD CONSTRAINT "FK_fedd75244556b90cd6a92b7c149" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "recordings"
            ADD CONSTRAINT "FK_5e01e48b3effbeedb99e6867b40" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "transcript_speakers"
            ADD CONSTRAINT "FK_efcc6b1c1c209238b5dc9e5b96b" FOREIGN KEY ("transcript_id") REFERENCES "transcripts"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "transcripts"
            ADD CONSTRAINT "FK_ddd7a788685863cb9266d173438" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "transcript_segments"
            ADD CONSTRAINT "FK_498db09f6110e4d51940c558540" FOREIGN KEY ("transcript_id") REFERENCES "transcripts"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "transcript_segments" DROP CONSTRAINT "FK_498db09f6110e4d51940c558540"
        `);
    await queryRunner.query(`
            ALTER TABLE "transcripts" DROP CONSTRAINT "FK_ddd7a788685863cb9266d173438"
        `);
    await queryRunner.query(`
            ALTER TABLE "transcript_speakers" DROP CONSTRAINT "FK_efcc6b1c1c209238b5dc9e5b96b"
        `);
    await queryRunner.query(`
            ALTER TABLE "recordings" DROP CONSTRAINT "FK_5e01e48b3effbeedb99e6867b40"
        `);
    await queryRunner.query(`
            ALTER TABLE "attendance" DROP CONSTRAINT "FK_fedd75244556b90cd6a92b7c149"
        `);
    await queryRunner.query(`
            ALTER TABLE "bots" DROP CONSTRAINT "FK_f83b746965baaca40e74702aaa8"
        `);
    await queryRunner.query(`
            DROP TABLE "transcript_segments"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_transcripts_meeting"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_transcripts_current"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_transcripts_bot"
        `);
    await queryRunner.query(`
            DROP TABLE "transcripts"
        `);
    await queryRunner.query(`
            DROP TABLE "transcript_speakers"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_recordings_meeting"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_recordings_bot_medium"
        `);
    await queryRunner.query(`
            DROP TABLE "recordings"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_attendance_meeting"
        `);
    await queryRunner.query(`
            DROP TABLE "attendance"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_bots_meeting"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_bots_idempotency"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_bots_provider"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_bots_notes_per_channel"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_bots_due"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_bots_media_due"
        `);
    await queryRunner.query(`
            DROP TABLE "bots"
        `);
  }
}
