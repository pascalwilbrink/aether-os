// The knowledge executions used (../docs/knowledge.md, Search).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionKnowledge1800500000000 implements MigrationInterface {
  name = 'ExecutionKnowledge1800500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "execution_knowledge" (
                "id" uuid NOT NULL,
                "task_id" uuid NOT NULL,
                "execution_id" uuid NOT NULL,
                "source" text NOT NULL,
                "ref_id" uuid NOT NULL,
                "version" integer NOT NULL,
                "kind" text,
                "title" text,
                "use" text NOT NULL,
                "uses" integer NOT NULL,
                "first_used_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "last_used_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_execution_knowledge_use" CHECK (use IN ('found', 'read')),
                CONSTRAINT "ck_execution_knowledge_source" CHECK (source IN ('seshat', 'episteme')),
                CONSTRAINT "PK_ce658ebf058c3ec34d61e398e99" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_execution_knowledge_task_id_first_used_at" ON "execution_knowledge" ("task_id", "first_used_at")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_execution_knowledge_use" ON "execution_knowledge" ("execution_id", "source", "ref_id", "version")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."uq_execution_knowledge_use"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_execution_knowledge_task_id_first_used_at"
        `);
    await queryRunner.query(`
            DROP TABLE "execution_knowledge"
        `);
  }
}
