import { MigrationInterface, QueryRunner } from 'typeorm';

/** Where agents sit: their department, teams and responsibilities. */
export class AgentPlacements1797600000000 implements MigrationInterface {
  name = 'AgentPlacements1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "agent_placements" (
                "organization_id" uuid NOT NULL,
                "agent_id" uuid NOT NULL,
                "department_id" uuid,
                "team_ids" uuid array NOT NULL,
                "responsibilities" jsonb NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                CONSTRAINT "pk_agent_placements" PRIMARY KEY ("organization_id", "agent_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_agent_placements_organization_id_department_id" ON "agent_placements" ("organization_id", "department_id")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "agent_placements"
        `);
  }
}
