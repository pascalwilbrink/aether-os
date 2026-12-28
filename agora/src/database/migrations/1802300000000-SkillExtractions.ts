import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A curator's extractions and the template its tasks come from. */
export class SkillExtractions1802300000000 implements MigrationInterface {
  name = 'SkillExtractions1802300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings"
            ADD "curator_template_id" uuid
        `);
    await queryRunner.query(`
            CREATE TABLE "skill_extractions" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "reason" text NOT NULL,
                "status" text NOT NULL,
                "agent_id" uuid NOT NULL,
                "skill_id" uuid,
                "candidate_id" uuid,
                "evidence_project_id" uuid NOT NULL,
                "evidence_task_ids" jsonb NOT NULL,
                "note" text,
                "task_id" uuid,
                "failure" jsonb,
                "requested_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_skill_extractions_status" CHECK (status IN ('requested', 'running', 'succeeded', 'failed')),
                CONSTRAINT "ck_skill_extractions_reason" CHECK (reason IN ('person', 'revision')),
                CONSTRAINT "PK_skill_extractions" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_skill_extractions_organization_id_created_at" ON "skill_extractions" ("organization_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_skill_extractions_task_id" ON "skill_extractions" ("task_id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "skill_extractions"`);
    await queryRunner.query(`
            ALTER TABLE "skill_evolution_settings" DROP COLUMN "curator_template_id"
        `);
  }
}
