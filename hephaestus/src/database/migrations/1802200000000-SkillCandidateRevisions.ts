// Skill candidates' revisions (../docs/skill-evolution.md, step 3): the
// files a candidate's trial agent version runs, from Agora's
// `skill-candidate.trial-opened`.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class SkillCandidateRevisions1802200000000 implements MigrationInterface {
  name = 'SkillCandidateRevisions1802200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "skill_candidate_revisions" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "candidate_id" uuid NOT NULL,
                "revision" integer NOT NULL,
                "name" text NOT NULL,
                "description" text NOT NULL,
                "files" jsonb NOT NULL,
                "file_count" integer NOT NULL,
                "size_bytes" integer NOT NULL,
                "trial_agent_version_id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_skill_candidate_revisions" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_skill_candidate_revisions_candidate_revision"
                ON "skill_candidate_revisions" ("candidate_id", "revision")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "skill_candidate_revisions"`);
  }
}
