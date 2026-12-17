// The `work-item.create` command (ergon/CLAUDE.md, Commands): the
// command's eventId on the work item it made, one per organization.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkItemCreationKeys1799600000000 implements MigrationInterface {
  name = 'WorkItemCreationKeys1799600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "work_items"
            ADD "creation_key" text
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_items_creation_key" ON "work_items" ("organization_id", "creation_key")
            WHERE creation_key IS NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."ux_work_items_creation_key"`);
    await queryRunner.query(
      `ALTER TABLE "work_items" DROP COLUMN "creation_key"`,
    );
  }
}
