// Comments on work items, by people and agents, with their earlier texts
// (ergon/CLAUDE.md, WorkComment).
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
];
const KINDS = [
  ...KINDS_BEFORE,
  'comment_added',
  'comment_edited',
  'comment_deleted',
];

const kindCheck = (kinds: string[]) =>
  `ADD CONSTRAINT "ck_work_activity_kind" CHECK (kind IN (${kinds.map((kind) => `'${kind}'`).join(', ')}))`;

export class WorkComments1799200000000 implements MigrationInterface {
  name = 'WorkComments1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "work_comments" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "work_item_id" uuid NOT NULL,
                "body" text,
                "author" jsonb NOT NULL,
                "version" integer NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "body_written_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "edited_at" TIMESTAMP WITH TIME ZONE,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "deleted_by" jsonb,
                CONSTRAINT "PK_fc69933c337c9bc8d655199bcff" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_work_comments_work_item_created_at_id" ON "work_comments" ("work_item_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE TABLE "work_comment_revisions" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "comment_id" uuid NOT NULL,
                "version" integer NOT NULL,
                "body" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_f6440560abf74004a7c288d8c10" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_comment_revisions_comment_version" ON "work_comment_revisions" ("comment_id", "version")
        `);
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(`ALTER TABLE "work_activity" ${kindCheck(KINDS)}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "work_activity" WHERE kind LIKE 'comment_%'`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" ${kindCheck(KINDS_BEFORE)}`,
    );
    await queryRunner.query(`DROP TABLE "work_comment_revisions"`);
    await queryRunner.query(`DROP TABLE "work_comments"`);
  }
}
