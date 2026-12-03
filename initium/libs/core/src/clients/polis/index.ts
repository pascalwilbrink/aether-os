/**
 * Polis's HTTP API, generated from ../contracts/polis.openapi.yaml
 * (`pnpm generate:api`), with `createClient` from ./generated/client.
 * Services don't call it directly: they go through `PolisGateway`
 * (libs/onboarding).
 */
export * as PolisApi from './generated/index.js';
export { createClient as createPolisHttpClient } from './generated/client/index.js';
