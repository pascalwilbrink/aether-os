// Budgets per API key (../docs/agent-calls.md): the calls of tokens from a
// key, and the budget scope.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ApiKeyBudgets1803000000000 implements MigrationInterface {
  name = 'ApiKeyBudgets1803000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "model_calls" ADD "api_key_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "ix_model_calls_api_key_id_created_at" ON "model_calls" ("api_key_id", "created_at")`,
    );
    await queryRunner.query(
      `ALTER TABLE "budgets" DROP CONSTRAINT "ck_budgets_scope"`,
    );
    await queryRunner.query(
      `ALTER TABLE "budgets" ADD CONSTRAINT "ck_budgets_scope" CHECK (scope IN ('organization', 'project', 'agent', 'task_tree', 'api_key'))`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
