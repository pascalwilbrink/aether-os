// Regressions detected from agent outcomes, once per version and measure
// (CLAUDE.md, Agent outcomes; ../docs/outcomes.md).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentVersionRegressions1801700000000 implements MigrationInterface {
  name = 'AgentVersionRegressions1801700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "agent_version_regressions" (
      "id" uuid NOT NULL,
      "organization_id" uuid NOT NULL,
      "agent_id" uuid NOT NULL,
      "agent_version_id" uuid NOT NULL,
      "previous_agent_version_id" uuid NOT NULL,
      "measure" text NOT NULL,
      "hits" integer NOT NULL,
      "count" integer NOT NULL,
      "previous_hits" integer NOT NULL,
      "previous_count" integer NOT NULL,
      "same_templates" boolean NOT NULL,
      "detected_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_agent_version_regressions" PRIMARY KEY ("id")
    )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_agent_version_regressions_version_measure" ON "agent_version_regressions" ("agent_version_id", "measure")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_agent_version_regressions_org_agent" ON "agent_version_regressions" ("organization_id", "agent_id")`,
    );
  }

  public async down(): Promise<void> {
    // No down migrations (docs/engineering.md).
  }
}
