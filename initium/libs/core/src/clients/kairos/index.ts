/**
 * Kairos's HTTP API, generated from ../contracts/kairos.openapi.yaml
 * (`pnpm generate:api`). Services go through `KairosGateway`
 * (libs/onboarding).
 */
export * as KairosApi from './generated/index.js';
export { createClient as createKairosHttpClient } from './generated/client/index.js';
