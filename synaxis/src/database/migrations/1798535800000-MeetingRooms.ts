import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Rooms (docs/synaxis.md, step 5): an `aether_room` channel's room on LiveKit. */
export class MeetingRooms1798535800000 implements MigrationInterface {
  name = 'MeetingRooms1798535800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels"
            ADD "room_name" text
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "meeting_channels" DROP COLUMN "room_name"
        `);
  }
}
