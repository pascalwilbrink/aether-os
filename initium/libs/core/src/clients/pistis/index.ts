/**
 * Pistis's HTTP API, generated from ../contracts/pistis.openapi.yaml
 * (`pnpm generate:api`): the service account a plan's setup task runs as.
 * Services go through `PlanGateway` (libs/applications).
 */
export * as PistisApi from './generated/index.js';
export { createClient as createPistisHttpClient } from './generated/client/index.js';
