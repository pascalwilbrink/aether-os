// Rate limits' counts, shared by every instance (Krepis's
// PostgresRateLimitStore; docs/api.md, Rate limiting).
import { MigrationInterface, QueryRunner } from 'typeorm';

export class RateLimitWindows1797000000000 implements MigrationInterface {
  name = 'RateLimitWindows1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "rate_limit_windows" (
                "key" text NOT NULL,
                "window_start" TIMESTAMP WITH TIME ZONE NOT NULL,
                "count" integer NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_9417b505596cea358b6bb991dd3" PRIMARY KEY ("key")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_rate_limit_windows_expires_at" ON "rate_limit_windows" ("expires_at")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "rate_limit_windows"
        `);
  }
}
