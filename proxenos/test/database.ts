import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE installations, repositories, connect_requests, webhook_deliveries, repository_links, pull_requests, outbox, access_changes, inbox, rate_limit_windows, recall_connections, meeting_bots, recall_deliveries',
    );
}
