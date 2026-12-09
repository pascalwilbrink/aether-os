// A count of changes for ETag and If-Match (docs/api.md, Optimistic
// concurrency); rows from before it start at 1.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class EvaluatorVersionRevisions1797300000000 implements MigrationInterface {
  name = 'EvaluatorVersionRevisions1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evaluator_versions" ADD "revision" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "evaluator_versions" ALTER COLUMN "revision" DROP DEFAULT`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
