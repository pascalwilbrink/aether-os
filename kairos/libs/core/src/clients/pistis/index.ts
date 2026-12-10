/**
 * Pistis's HTTP API, generated from ../contracts/pistis.openapi.yaml
 * (`pnpm generate:api`): `PistisApi.createServiceAccount({ client, path,
 * body })` etc., with `createClient` from ./generated/client. Services
 * don't call it directly: they go through `AutomationAccounts`
 * (libs/tenancy).
 */
export * as PistisApi from './generated/index.js';
export { createClient as createPistisHttpClient } from './generated/client/index.js';
