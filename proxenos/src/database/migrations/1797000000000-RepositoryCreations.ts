// Repositories created on GitHub through Proxenos, kept before GitHub is
// called so a retry with the same Idempotency-Key is answered once.
import { MigrationInterface, QueryRunner } from 'typeorm';

export class RepositoryCreations1797000000000 implements MigrationInterface {
  name = 'RepositoryCreations1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "repository_creations" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "installation_id" uuid NOT NULL,
                "requested_by" text NOT NULL,
                "idempotency_key" text NOT NULL,
                "full_name" text NOT NULL,
                "description" text NOT NULL,
                "private" boolean NOT NULL,
                "repository_id" uuid,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "uq_repository_creations_key" UNIQUE ("requested_by", "idempotency_key"),
                CONSTRAINT "PK_5320bc38d751ecb780e193e4770" PRIMARY KEY ("id")
            )
        `);
  }

  // No down migrations (docs/engineering.md).
  public async down(): Promise<void> {}
}
