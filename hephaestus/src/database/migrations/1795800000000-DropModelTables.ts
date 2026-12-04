import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drops the model gateway's old tables (`models`, `model_prices`,
 * `model_keys`, `budgets`, `model_calls`): Pylon owns that data
 * (../docs/pylon.md), and nothing here has read them since. Run Pylon's
 * `pnpm import:hephaestus` before this migration in any database whose
 * calls, keys or budgets should be kept: afterwards there's nothing left to
 * import. (The keys themselves are in OpenBao, at the paths Pylon uses.)
 */
export class DropModelTables1795800000000 implements MigrationInterface {
  name = 'DropModelTables1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "model_calls", "model_prices", "models", "model_keys", "budgets"`,
    );
  }

  public async down(): Promise<void> {
    // The rows are gone: recreating empty tables would only bring back
    // what nothing reads.
    throw new Error(
      "DropModelTables can't be reverted: the model gateway's data is Pylon's (../docs/pylon.md).",
    );
  }
}
