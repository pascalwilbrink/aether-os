// Model keys' version, for ETag and If-Match (docs/api.md, Optimistic
// concurrency); keys set before it start at 1.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ModelKeyVersions1797300000000 implements MigrationInterface {
  name = 'ModelKeyVersions1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "model_keys" ADD "version" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "model_keys" ALTER COLUMN "version" DROP DEFAULT`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
