// Work assigned to teams (Polis's, asked of Polis) and councils (Agora's,
// copied from its events): ergon/CLAUDE.md, WorkAssignment.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class TeamAndCouncilAssignees1799100000000 implements MigrationInterface {
  name = 'TeamAndCouncilAssignees1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "councils" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "name" text NOT NULL,
                "status" text NOT NULL,
                "version" integer NOT NULL,
                "received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_councils_status" CHECK (status IN ('active', 'archived')),
                CONSTRAINT "PK_4966fa6c4948bab2ea3e31e054d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_councils_organization_id" ON "councils" ("organization_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "work_assignments" DROP CONSTRAINT "ck_work_assignments_kind"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_assignments"
            ADD CONSTRAINT "ck_work_assignments_kind" CHECK (assignee_kind IN ('person', 'team', 'agent', 'council'))
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "work_assignments" WHERE assignee_kind IN ('team', 'council')
        `);
    await queryRunner.query(`
            ALTER TABLE "work_assignments" DROP CONSTRAINT "ck_work_assignments_kind"
        `);
    await queryRunner.query(`
            ALTER TABLE "work_assignments"
            ADD CONSTRAINT "ck_work_assignments_kind" CHECK (assignee_kind IN ('person', 'agent'))
        `);
    await queryRunner.query(`
            DROP TABLE "councils"
        `);
  }
}
