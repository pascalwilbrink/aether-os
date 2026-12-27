// Kairos's copy of organizations' status from Polis's events: suspended or
// being deleted, their automations fire nothing (docs/deletion.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class OrganizationStates1798600000000 implements MigrationInterface {
  name = 'OrganizationStates1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "organization_states" ("id" uuid NOT NULL, "status" text NOT NULL, "version" integer NOT NULL, "synced_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "ck_organization_states_status" CHECK (status IN ('active', 'suspended', 'deleting')), CONSTRAINT "PK_organization_states" PRIMARY KEY ("id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "organization_states"`);
  }
}
