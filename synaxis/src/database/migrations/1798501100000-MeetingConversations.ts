import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Meetings' conversations with agents (docs/synaxis.md, step 3): who opened one, its council version, and collecting its transcript. */
export class MeetingConversations1798501100000 implements MigrationInterface {
  name = 'MeetingConversations1798501100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "started_by" text
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "council_version_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "collected_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "collect_attempts" integer NOT NULL DEFAULT '0'
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "collect_after" TIMESTAMP WITH TIME ZONE
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "collect_after"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "collect_attempts"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "collected_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "council_version_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "started_by"
        `);
  }
}
