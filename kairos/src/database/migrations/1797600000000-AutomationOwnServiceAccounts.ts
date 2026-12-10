// An automation's own service account (docs/identity.md): whether
// `action.serviceAccountId` was made by Kairos for it. Existing automations
// named theirs.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AutomationOwnServiceAccounts1797600000000 implements MigrationInterface {
  name = 'AutomationOwnServiceAccounts1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "automations" ADD "own_service_account" boolean NOT NULL DEFAULT false
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "automations" DROP COLUMN "own_service_account"
        `);
  }
}
