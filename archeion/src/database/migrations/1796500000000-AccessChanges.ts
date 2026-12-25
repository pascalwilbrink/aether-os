// Polis's access changes (Krepis's AccessChanges: tokens issued before a
// principal's access changed are refused).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccessChanges1796500000000 implements MigrationInterface {
  name = 'AccessChanges1796500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
  }
}
