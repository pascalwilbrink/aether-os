import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Provisioning plans (`provisioning_plans`): compositions kept as steps for Initium to apply. */
export class ProvisioningPlans1799000000000 implements MigrationInterface {
  name = 'ProvisioningPlans1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "provisioning_plans" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "source_kind" text NOT NULL,
                "source_name" text NOT NULL,
                "source_display_name" text,
                "source_version_id" uuid NOT NULL,
                "source_version" text NOT NULL,
                "parameters" jsonb NOT NULL,
                "composition" jsonb NOT NULL,
                "steps" jsonb NOT NULL,
                "files" jsonb NOT NULL,
                "inputs_sha256" text NOT NULL,
                "output_sha256" text NOT NULL,
                "idempotency_key" text NOT NULL,
                "created_by" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "uq_provisioning_plans_organization_creator_key" UNIQUE ("organization_id", "created_by", "idempotency_key"),
                CONSTRAINT "pk_provisioning_plans" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_provisioning_plans_organization_id_created_at_id" ON "provisioning_plans" ("organization_id", "created_at", "id")
        `);
  }

  public async down(): Promise<void> {
    // No down migrations (../docs/engineering.md).
  }
}
