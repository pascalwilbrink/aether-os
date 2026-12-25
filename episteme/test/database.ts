import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE knowledge_audit, knowledge_attachments, knowledge_relationships, knowledge_file_deletions, knowledge_categories, knowledge_type_schemas, knowledge_reviews, knowledge_versions, knowledge_resources, persons, outbox, inbox, access_changes, rate_limit_windows',
    );
}
