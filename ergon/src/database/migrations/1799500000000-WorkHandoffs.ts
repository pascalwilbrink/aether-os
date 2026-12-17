// Handoffs: someone asked to take over, review or help with work, and how
// that was decided (ergon/CLAUDE.md, WorkHandoff).
import { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS_BEFORE = [
  'created',
  'updated',
  'status_changed',
  'assignment_started',
  'assignment_ended',
  'dependency_added',
  'dependency_removed',
  'execution_started',
  'execution_finished',
  'comment_added',
  'comment_edited',
  'comment_deleted',
  'artifact_linked',
  'artifact_unlinked',
];
const KINDS = [...KINDS_BEFORE, 'handoff_requested', 'handoff_resolved'];

const kindCheck = (kinds: string[]) =>
  `ADD CONSTRAINT "ck_work_activity_kind" CHECK (kind IN (${kinds.map((kind) => `'${kind}'`).join(', ')}))`;

export class WorkHandoffs1799500000000 implements MigrationInterface {
  name = 'WorkHandoffs1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "work_handoffs" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "work_item_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "from" jsonb,
                "to_kind" text NOT NULL,
                "to_id" uuid NOT NULL,
                "to_version_id" uuid,
                "reason" text NOT NULL,
                "status" text NOT NULL,
                "requested_by" jsonb NOT NULL,
                "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "resolved_by" jsonb,
                "resolved_at" TIMESTAMP WITH TIME ZONE,
                "comment" text,
                "assignment_id" uuid,
                "version" integer NOT NULL,
                CONSTRAINT "ck_work_handoffs_kind" CHECK (kind IN ('review', 'delegation', 'assistance', 'takeover')),
                CONSTRAINT "ck_work_handoffs_status" CHECK (status IN ('requested', 'accepted', 'declined', 'cancelled')),
                CONSTRAINT "ck_work_handoffs_to_kind" CHECK (to_kind IN ('person', 'team', 'agent', 'council')),
                CONSTRAINT "PK_5b6bc7212fbce4db306e965affe" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_handoffs_requested" ON "work_handoffs" ("work_item_id")
            WHERE status = 'requested'
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_work_handoffs_work_item_requested_at_id" ON "work_handoffs" ("work_item_id", "requested_at", "id")
        `);
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(`ALTER TABLE "work_activity" ${kindCheck(KINDS)}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "work_activity" WHERE kind LIKE 'handoff_%'`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" ${kindCheck(KINDS_BEFORE)}`,
    );
    await queryRunner.query(`DROP TABLE "work_handoffs"`);
  }
}
