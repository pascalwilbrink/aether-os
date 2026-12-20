// Claude Code routines' runs (../docs/routines.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class RoutineRuns1800000000000 implements MigrationInterface {
  name = 'RoutineRuns1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "routine_runs" ("id" uuid NOT NULL, "organization_id" uuid NOT NULL, "task_id" uuid NOT NULL, "execution_id" uuid NOT NULL, "round" integer NOT NULL, "routine_id" text NOT NULL, "status" text NOT NULL, "report_token_hash" text NOT NULL, "session_id" text, "session_url" text, "base_sha" text, "report" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "ck_routine_runs_status" CHECK (status IN ('starting', 'running', 'reported', 'cancelled', 'failed')), CONSTRAINT "PK_7f200f656d904fed042101e93f7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_routine_runs_execution_id_round" ON "routine_runs" ("execution_id", "round") `,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_routine_runs_routine_id_created_at" ON "routine_runs" ("routine_id", "created_at") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "routine_runs"`);
  }
}
