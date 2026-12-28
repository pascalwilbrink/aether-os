// Trial agent versions (../docs/skill-evolution.md, step 2): drafts Agora
// opened for evaluation, kept as `draft` rows that only Kriterion's
// evaluation tasks pin, while their trial is open.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentVersionTrials1802100000000 implements MigrationInterface {
  name = 'AgentVersionTrials1802100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "agent_versions"
                ADD "trial_open" boolean NOT NULL DEFAULT false
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_versions" DROP COLUMN "trial_open"`,
    );
  }
}
