// Agent versions' policy set pins (Agora's agent-version.published), for
// the model policy's agent-scoped sets (docs/policies.md, Models).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentVersionPins1796600000000 implements MigrationInterface {
  name = 'AgentVersionPins1796600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "agent_versions" (
                "id" uuid NOT NULL,
                "agent_id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "policy_set_version_id" uuid,
                "published_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_1707ad895314a76125e4ece3a27" PRIMARY KEY ("id")
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "agent_versions"
        `);
  }
}
