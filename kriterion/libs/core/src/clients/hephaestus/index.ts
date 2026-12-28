/**
 * Hephaestus's HTTP API, generated from ../contracts/hephaestus.openapi.yaml
 * (`pnpm generate:api`): `HephaestusApi.getTaskBrief({ client, path })`,
 * with `createClient` from ./generated/client. Services don't call it
 * directly: they go through `TaskBriefs` (libs/suites).
 */
export * as HephaestusApi from './generated/index.js';
export { createClient as createHephaestusHttpClient } from './generated/client/index.js';
