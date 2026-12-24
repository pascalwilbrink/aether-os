// Mnemon's schema: the audit entries (../../../docs/audit.md), and Krepis's
// outbox, inbox, access changes and rate-limit windows.
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Initial1798000000000 implements MigrationInterface {
  name = 'Initial1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "audit_entries" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "project_id" uuid,
                "service" text NOT NULL,
                "event_type" text NOT NULL,
                "schema_version" integer NOT NULL,
                "aggregate_id" text NOT NULL,
                "aggregate_version" integer NOT NULL,
                "actor_sub" text,
                "actor_type" text,
                "actor_acted_for" text,
                "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "payload" jsonb NOT NULL,
                "payload_truncated" boolean NOT NULL,
                CONSTRAINT "PK_6b1623bcad4d04530b76548d619" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_audit_entries_organization_occurred" ON "audit_entries" ("organization_id", "occurred_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_audit_entries_organization_aggregate" ON "audit_entries" ("organization_id", "aggregate_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_audit_entries_occurred" ON "audit_entries" ("occurred_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "outbox" (
                "id" uuid NOT NULL,
                "exchange" text NOT NULL,
                "routing_key" text NOT NULL,
                "message" jsonb NOT NULL,
                "headers" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                "attempts" integer NOT NULL,
                "last_error" text,
                CONSTRAINT "PK_340ab539f309f03bdaa14aa7649" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_outbox_unpublished_created_at" ON "outbox" ("created_at", "id")
            WHERE published_at IS NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "inbox" (
                "event_id" uuid NOT NULL,
                "source" text NOT NULL,
                "event_type" text NOT NULL,
                "received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_9b85eb4cab41c7c6023b1e579d0" PRIMARY KEY ("event_id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "access_changes" (
                "organization_id" uuid NOT NULL,
                "sub" text NOT NULL,
                "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_383f45957d4b916456cb4d9cfed" PRIMARY KEY ("organization_id", "sub")
            )
        `);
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
    await queryRunner.query(`DROP TABLE "rate_limit_windows"`);
    await queryRunner.query(`DROP TABLE "access_changes"`);
    await queryRunner.query(`DROP TABLE "inbox"`);
    await queryRunner.query(`DROP TABLE "outbox"`);
    await queryRunner.query(`DROP TABLE "audit_entries"`);
  }
}
