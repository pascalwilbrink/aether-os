import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE users, user_providers, password_credentials, oidc_payloads, service_accounts, api_keys, outbox, root_account, access_changes, inbox, rate_limit_windows, email_tokens, user_factors, recovery_codes',
    );
}
