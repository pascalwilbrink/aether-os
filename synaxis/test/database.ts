import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE meetings, meeting_participants, meeting_channels, meeting_settings, meeting_changes, outbox, inbox, access_changes, rate_limit_windows',
    );
}
