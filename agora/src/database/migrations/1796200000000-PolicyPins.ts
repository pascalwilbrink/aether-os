import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An agent version's policy pin (../themis/CLAUDE.md): the agent-scoped
 * policy set version it runs under; null for none, and for every version
 * made before pins.
 */
export class PolicyPins1796200000000 implements MigrationInterface {
  name = 'PolicyPins1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_versions" ADD "policy_set_version_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_versions" DROP COLUMN "policy_set_version_id"`,
    );
  }
}
