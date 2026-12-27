/**
 * Themis's HTTP API, generated from ../contracts/themis.openapi.yaml
 * (`pnpm generate:api`). Services go through `PlanGateway`
 * (libs/applications): a plan's policy sets.
 */
export * as ThemisApi from './generated/index.js';
export { createClient as createThemisHttpClient } from './generated/client/index.js';
