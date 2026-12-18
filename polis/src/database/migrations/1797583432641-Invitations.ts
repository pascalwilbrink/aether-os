import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invitations (`../docs/invitations.md`): `person_invitations`, the
 * organizations' settings (`requireVerifiedEmail`) and whether a user's
 * address is verified (Pistis's `emailVerified`).
 */
export class Invitations1797583432641 implements MigrationInterface {
  name = 'Invitations1797583432641';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "person_invitations" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "person_id" uuid NOT NULL,
                "role" text NOT NULL,
                "status" text NOT NULL,
                "invited_by" text NOT NULL,
                "invited_by_type" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "decided_at" TIMESTAMP WITH TIME ZONE,
                "revoked_by" text,
                "revoke_reason" text,
                "membership_id" uuid,
                "version" integer NOT NULL DEFAULT '1',
                CONSTRAINT "ck_person_invitations_revoke_reason" CHECK (
                    revoke_reason IS NULL
                    OR revoke_reason IN (
                        'revoked',
                        'inviter_lost_access',
                        'person_deleted'
                    )
                ),
                CONSTRAINT "ck_person_invitations_status" CHECK (
                    status IN ('pending', 'accepted', 'revoked', 'expired')
                ),
                CONSTRAINT "ck_person_invitations_role" CHECK (role IN ('admin', 'member', 'viewer')),
                CONSTRAINT "PK_3c859dfaa66d183ebb550a1c0d4" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_person_invitations_expires_at_pending" ON "person_invitations" ("expires_at")
            WHERE status = 'pending'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_person_invitations_person_id_created_at_id" ON "person_invitations" ("person_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_person_invitations_organization_id_created_at_id" ON "person_invitations" ("organization_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_person_invitations_person_id_pending" ON "person_invitations" ("person_id")
            WHERE status = 'pending'
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations"
            ADD "settings" jsonb NOT NULL DEFAULT '{}'
        `);
    await queryRunner.query(`
            ALTER TABLE "users"
            ADD "email_verified" boolean NOT NULL DEFAULT false
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "users" DROP COLUMN "email_verified"
        `);
    await queryRunner.query(`
            ALTER TABLE "organizations" DROP COLUMN "settings"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_person_invitations_person_id_pending"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_person_invitations_organization_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_person_invitations_person_id_created_at_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."ix_person_invitations_expires_at_pending"
        `);
    await queryRunner.query(`
            DROP TABLE "person_invitations"
        `);
  }
}
