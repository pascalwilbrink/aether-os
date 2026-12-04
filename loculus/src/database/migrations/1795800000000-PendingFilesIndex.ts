import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Pending files by age, for sweeping the ones never completed. */
export class PendingFilesIndex1795800000000 implements MigrationInterface {
  name = 'PendingFilesIndex1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "ix_files_pending_created" ON "files" ("created_at") WHERE status = 'pending'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."ix_files_pending_created"`);
  }
}
