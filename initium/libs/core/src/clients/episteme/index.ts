/**
 * Episteme's HTTP API, generated from ../contracts/episteme.openapi.yaml
 * (`pnpm generate:api`). Services go through `PlanGateway`
 * (libs/applications): a plan's knowledge resources.
 */
export * as EpistemeApi from './generated/index.js';
export { createClient as createEpistemeHttpClient } from './generated/client/index.js';
