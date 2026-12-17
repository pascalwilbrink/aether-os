// Work templates: reusable definitions of work, and the template a work
// item was made from (ergon/CLAUDE.md, WorkTemplate).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkTemplates1799800000000 implements MigrationInterface {
  name = 'WorkTemplates1799800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "work_templates" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "scope_id" uuid NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "content" jsonb NOT NULL,
                "status" text NOT NULL,
                "created_by" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "ck_work_templates_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_eeb6cf9c44701fd007a96dbd4f6" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_templates_scope_name" ON "work_templates" ("organization_id", "scope_id", "name")
        `);
    await queryRunner.query(`
            ALTER TABLE "work_items"
            ADD "template_id" uuid
        `);
    await queryRunner.query(`
            ALTER TABLE "work_items"
            ADD "template_version" integer
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "work_items" DROP COLUMN "template_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_items" DROP COLUMN "template_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."ux_work_templates_scope_name"`,
    );
    await queryRunner.query(`DROP TABLE "work_templates"`);
  }
}
