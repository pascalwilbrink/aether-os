import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * API keys limited to a project and to agents (docs/agent-calls.md): their
 * tokens carry `project_id` and `agent_ids`.
 */
export class ApiKeyScopes1803000000000 implements MigrationInterface {
  name = 'ApiKeyScopes1803000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "api_keys" ADD "project_id" uuid, ADD "agent_ids" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "api_keys" DROP COLUMN "agent_ids", DROP COLUMN "project_id"`,
    );
  }
}
