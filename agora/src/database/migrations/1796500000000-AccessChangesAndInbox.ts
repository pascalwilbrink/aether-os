// Polis's access changes (Krepis's AccessChanges: tokens issued before a
// principal's access changed are refused), and the inbox they arrive through.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccessChangesAndInbox1796500000000 implements MigrationInterface {
  name = 'AccessChangesAndInbox1796500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
            CREATE TABLE "access_changes" (
                "organization_id" uuid NOT NULL,
                "sub" text NOT NULL,
                "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_383f45957d4b916456cb4d9cfed" PRIMARY KEY ("organization_id", "sub")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "access_changes"
        `);
    await queryRunner.query(`
            DROP TABLE "inbox"
        `);
  }
}
