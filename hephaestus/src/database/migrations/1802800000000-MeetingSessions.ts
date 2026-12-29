import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Meetings' sessions (docs/synaxis.md): the meeting, its people and brief, and who wrote each message. */
export class MeetingSessions1802800000000 implements MigrationInterface {
  name = 'MeetingSessions1802800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "sessions"
            ADD "meeting_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "sessions"
            ADD "people" jsonb NOT NULL DEFAULT '[]'
        `);
    await queryRunner.query(`
            ALTER TABLE "sessions"
            ADD "brief" text
        `);
    await queryRunner.query(`
            ALTER TABLE "session_messages"
            ADD "author_user_id" text
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_sessions_meeting_id" ON "sessions" ("meeting_id")
            WHERE meeting_id IS NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."uq_sessions_meeting_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "session_messages" DROP COLUMN "author_user_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "sessions" DROP COLUMN "brief"
        `);
    await queryRunner.query(`
            ALTER TABLE "sessions" DROP COLUMN "people"
        `);
    await queryRunner.query(`
            ALTER TABLE "sessions" DROP COLUMN "meeting_id"
        `);
  }
}
