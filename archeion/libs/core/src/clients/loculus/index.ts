/**
 * Loculus's HTTP API, generated from ../contracts/loculus.openapi.yaml
 * (`pnpm generate:api`): packages are the organization's own files there.
 * Services go through `PackageStore` (libs/packages).
 */
export * as LoculusApi from './generated/index.js';
export { createClient as createLoculusHttpClient } from './generated/client/index.js';
