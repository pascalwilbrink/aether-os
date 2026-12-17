// Work queues: named views of work waiting for someone, by filter
// (ergon/CLAUDE.md, WorkQueue).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkQueues1799700000000 implements MigrationInterface {
  name = 'WorkQueues1799700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "work_queues" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "scope_id" uuid NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "owner" jsonb,
                "filter" jsonb NOT NULL,
                "created_by" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL,
                CONSTRAINT "PK_a9e79b8a92d3402aa74e359f4e7" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_queues_scope_name" ON "work_queues" ("organization_id", "scope_id", "name")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."ux_work_queues_scope_name"`);
    await queryRunner.query(`DROP TABLE "work_queues"`);
  }
}
