/**
 * Ergon's HTTP API, generated from ../contracts/ergon.openapi.yaml
 * (`pnpm generate:api`). Services go through `PlanGateway`
 * (libs/applications): a plan's work templates.
 */
export * as ErgonApi from './generated/index.js';
export { createClient as createErgonHttpClient } from './generated/client/index.js';
