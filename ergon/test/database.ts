import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE work_executions, work_activity, work_dependencies, work_assignments, work_items, persons, agents, outbox, inbox, access_changes, rate_limit_windows',
    );
}
