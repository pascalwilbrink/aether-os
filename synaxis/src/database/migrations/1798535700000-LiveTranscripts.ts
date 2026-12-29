import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Live transcripts (docs/synaxis.md, step 4): bots' live tokens, segments' sources, segments on the stream. */
export class LiveTranscripts1798535700000 implements MigrationInterface {
  name = 'LiveTranscripts1798535700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "bots"
            ADD "live_token" text
        `);
    await queryRunner.query(`
            ALTER TABLE "transcript_segments"
            ADD "source_key" text
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_transcript_segments_source" ON "transcript_segments" ("transcript_id", "source_key")
            WHERE source_key IS NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes"
            ADD "kind" text NOT NULL DEFAULT 'meeting'
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes"
            ADD "segments" jsonb
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes"
            ALTER COLUMN "meeting" DROP NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "meeting_changes" WHERE "meeting" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes"
            ALTER COLUMN "meeting" SET NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes" DROP COLUMN "segments"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_changes" DROP COLUMN "kind"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_transcript_segments_source"
        `);
    await queryRunner.query(`
            ALTER TABLE "transcript_segments" DROP COLUMN "source_key"
        `);
    await queryRunner.query(`
            ALTER TABLE "bots" DROP COLUMN "live_token"
        `);
  }
}
