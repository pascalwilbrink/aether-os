// What Kriterion's outcomes need from tasks (../docs/outcomes.md): time in
// each status, and people's ratings.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskOutcomeSignals1801500000000 implements MigrationInterface {
  name = 'TaskOutcomeSignals1801500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "tasks"
                ADD "status_since" TIMESTAMP WITH TIME ZONE,
                ADD "paused_seconds" integer NOT NULL DEFAULT 0,
                ADD "review_wait_seconds" integer NOT NULL DEFAULT 0
        `);
    await queryRunner.query(`
            UPDATE "tasks" SET "status_since" = "updated_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "tasks" ALTER COLUMN "status_since" SET NOT NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "task_feedback" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid NOT NULL,
                "task_id" uuid NOT NULL,
                "rating" text NOT NULL,
                "comment" text,
                "given_by" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "version" integer NOT NULL DEFAULT 1,
                CONSTRAINT "ck_task_feedback_rating" CHECK (rating IN ('good', 'bad')),
                CONSTRAINT "PK_task_feedback" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_task_feedback_task_id_created_at" ON "task_feedback" ("task_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_task_feedback_task_id_given_by" ON "task_feedback" ("task_id", "given_by")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "task_feedback"`);
    await queryRunner.query(`
            ALTER TABLE "tasks"
                DROP COLUMN "review_wait_seconds",
                DROP COLUMN "paused_seconds",
                DROP COLUMN "status_since"
        `);
  }
}
