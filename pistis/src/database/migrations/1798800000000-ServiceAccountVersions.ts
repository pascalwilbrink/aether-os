import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A version on each service account, for the order of its events
 * (`service-account.created`, `.disabled`, `.enabled`).
 */
export class ServiceAccountVersions1798800000000 implements MigrationInterface {
  name = 'ServiceAccountVersions1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "service_accounts" ADD "version" integer NOT NULL DEFAULT 1`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "service_accounts" DROP COLUMN "version"`,
    );
  }
}
