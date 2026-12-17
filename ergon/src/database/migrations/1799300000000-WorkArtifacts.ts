// What belongs to work: artifacts kept once per organization and linked to
// work items with a role (ergon/CLAUDE.md, WorkArtifact).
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
];
const KINDS = [...KINDS_BEFORE, 'artifact_linked', 'artifact_unlinked'];

const kindCheck = (kinds: string[]) =>
  `ADD CONSTRAINT "ck_work_activity_kind" CHECK (kind IN (${kinds.map((kind) => `'${kind}'`).join(', ')}))`;

export class WorkArtifacts1799300000000 implements MigrationInterface {
  name = 'WorkArtifacts1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "work_artifacts" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "kind" text NOT NULL,
                "external_key" text NOT NULL,
                "title" text NOT NULL,
                "file_id" uuid,
                "repository" text,
                "number" integer,
                "knowledge_item_id" uuid,
                "task_id" uuid,
                "artifact_id" uuid,
                "url" text,
                "state" text,
                "state_updated_at" TIMESTAMP WITH TIME ZONE,
                "state_version" integer,
                "created_by" jsonb,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_work_artifacts_kind" CHECK (kind IN ('file', 'pull_request', 'knowledge_item', 'task_artifact', 'link')),
                CONSTRAINT "PK_78b912f342eb7d8b3e4c219eaca" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_artifacts_organization_external_key" ON "work_artifacts" ("organization_id", "external_key")
        `);
    await queryRunner.query(`
            CREATE TABLE "work_artifact_links" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "work_item_id" uuid NOT NULL,
                "artifact_id" uuid NOT NULL,
                "role" text NOT NULL,
                "linked_by" jsonb,
                "linked_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "ck_work_artifact_links_role" CHECK (role IN ('input', 'output', 'reference', 'evidence', 'deliverable')),
                CONSTRAINT "PK_f753889a3bdd8fee2033ec7851a" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_work_artifact_links_work_item_artifact_role" ON "work_artifact_links" ("work_item_id", "artifact_id", "role")
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_work_artifact_links_artifact_id" ON "work_artifact_links" ("artifact_id")
        `);
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(`ALTER TABLE "work_activity" ${kindCheck(KINDS)}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "work_activity" WHERE kind LIKE 'artifact_%'`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" DROP CONSTRAINT "ck_work_activity_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_activity" ${kindCheck(KINDS_BEFORE)}`,
    );
    await queryRunner.query(`DROP TABLE "work_artifact_links"`);
    await queryRunner.query(`DROP TABLE "work_artifacts"`);
  }
}
