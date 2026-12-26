import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The shared catalog's packages (`shared_packages`), kept in Archeion's own database. */
export class SharedPackages1799500000000 implements MigrationInterface {
  name = 'SharedPackages1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "shared_packages" (
                "id" uuid NOT NULL,
                "file_name" text NOT NULL,
                "sha256" text NOT NULL,
                "size_bytes" integer NOT NULL,
                "bytes" bytea NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "pk_shared_packages" PRIMARY KEY ("id")
            )
        `);
  }

  public async down(): Promise<void> {}
}
