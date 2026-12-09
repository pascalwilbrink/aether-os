import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE knowledge_items, knowledge_item_versions, knowledge_chunks, knowledge_embeddings, knowledge_repositories, project_departments, outbox, inbox, access_changes, rate_limit_windows',
    );
}
