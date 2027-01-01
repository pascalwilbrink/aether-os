import type { MigrationInterface, QueryRunner } from 'typeorm';

/** An execution's workspace across long waits (docs/tasks.md, Sandboxes across long waits). */
export class WorkspaceSnapshots1803400000000 implements MigrationInterface {
  name = 'WorkspaceSnapshots1803400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "executions" ADD "workspace" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "executions" DROP COLUMN "workspace"`);
  }
}
