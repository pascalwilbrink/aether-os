import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE outbox, inbox, evaluators, evaluator_versions, judgements, suites, suite_versions, evaluations, evaluation_results, access_changes, rate_limit_windows',
    );
}
