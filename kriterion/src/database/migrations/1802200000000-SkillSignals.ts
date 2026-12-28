// Skill signals: opportunities and struggling skill versions, each kept
// once per subject and four-week window (../docs/skill-evolution.md, Signals).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class SkillSignals1802200000000 implements MigrationInterface {
  name = 'SkillSignals1802200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "skill_signals" ("id" uuid NOT NULL, "organization_id" uuid NOT NULL, "kind" text NOT NULL, "subject" text NOT NULL, "window_start" date NOT NULL, "payload" jsonb NOT NULL, "detected_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "ck_skill_signals_kind" CHECK (kind IN ('opportunity', 'struggling')), CONSTRAINT "PK_skill_signals" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_skill_signals_subject_window" ON "skill_signals" ("organization_id", "kind", "subject", "window_start") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."uq_skill_signals_subject_window"`,
    );
    await queryRunner.query(`DROP TABLE "skill_signals"`);
  }
}
