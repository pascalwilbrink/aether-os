import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Tool calls' starts in executions' activity logs (docs/tasks.md, Activity). */
export class ToolCallStarts1802900000000 implements MigrationInterface {
  name = 'ToolCallStarts1802900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "execution_events" DROP CONSTRAINT "ck_execution_events_type"
        `);
    await queryRunner.query(`
            ALTER TABLE "execution_events"
            ADD CONSTRAINT "ck_execution_events_type" CHECK (
                    type IN ('log', 'model_call', 'tool_call_started', 'tool_call')
                )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "execution_events" WHERE type = 'tool_call_started'
        `);
    await queryRunner.query(`
            ALTER TABLE "execution_events" DROP CONSTRAINT "ck_execution_events_type"
        `);
    await queryRunner.query(`
            ALTER TABLE "execution_events"
            ADD CONSTRAINT "ck_execution_events_type" CHECK (type IN ('log', 'model_call', 'tool_call'))
        `);
  }
}
