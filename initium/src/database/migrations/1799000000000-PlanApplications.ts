import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Archeion's provisioning plans applied (`plan_applications`). */
export class PlanApplications1799000000000 implements MigrationInterface {
  name = 'PlanApplications1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "plan_applications" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "plan_id" uuid NOT NULL,
                "status" text NOT NULL,
                "project_ref" text,
                "service_account_id" uuid,
                "repository_id" uuid,
                "steps" jsonb NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                "version" integer NOT NULL,
                CONSTRAINT "uq_plan_applications_organization_id_plan_id" UNIQUE ("organization_id", "plan_id"),
                CONSTRAINT "ck_plan_applications_status" CHECK (status IN ('running', 'stopped', 'completed')),
                CONSTRAINT "pk_plan_applications" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_plan_applications_organization_id_created_by_created_at_id" ON "plan_applications" ("organization_id", "created_by", "created_at", "id")
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
