import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Rooms transcribed by Echo (docs/synaxis.md, step 5): the channel's transcription and its lease, the room's live transcript. */
export class RoomTranscriptions1798560000000 implements MigrationInterface {
  name = 'RoomTranscriptions1798560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "transcription_id" uuid,
            ADD "transcribe_after" TIMESTAMP WITH TIME ZONE,
            ADD "transcribe_attempts" integer NOT NULL DEFAULT '0'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_meeting_channels_transcribe" ON "meeting_channels" ("transcribe_after")
            WHERE medium = 'aether_room'
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_transcripts_room_live" ON "transcripts" ("channel_id")
            WHERE kind = 'live'
            AND bot_id IS NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_transcripts_room_live"`);
    await queryRunner.query(
      `DROP INDEX "public"."ix_meeting_channels_transcribe"`,
    );
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            DROP COLUMN "transcribe_attempts",
            DROP COLUMN "transcribe_after",
            DROP COLUMN "transcription_id"
        `);
  }
}
