import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Rooms' recordings (docs/synaxis.md, step 5): LiveKit's egress, collected into Loculus. */
export class RoomRecordings1798550300000 implements MigrationInterface {
  name = 'RoomRecordings1798550300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "recordings"
            ADD "egress_key" text,
            ADD "egress_id" text,
            ADD "collect_after" TIMESTAMP WITH TIME ZONE,
            ADD "collect_attempts" integer NOT NULL DEFAULT '0'
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_recordings_room_channel" ON "recordings" ("channel_id")
            WHERE egress_key IS NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_recordings_room_due" ON "recordings" ("collect_after")
            WHERE egress_key IS NOT NULL
            AND status = 'processing'
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."ix_recordings_room_due"`);
    await queryRunner.query(`DROP INDEX "public"."uq_recordings_room_channel"`);
    await queryRunner.query(`
            ALTER TABLE "recordings"
            DROP COLUMN "collect_attempts",
            DROP COLUMN "collect_after",
            DROP COLUMN "egress_id",
            DROP COLUMN "egress_key"
        `);
  }
}
