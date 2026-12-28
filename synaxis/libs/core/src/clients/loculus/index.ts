/**
 * Loculus's HTTP API, generated from ../contracts/loculus.openapi.yaml
 * (`pnpm generate:api`). Synaxis keeps recordings and transcripts as the
 * organization's own files (`/v1/organizations/{id}/files`, its own token
 * with `files:manage`), through `MediaFiles` (libs/media).
 */
export * as LoculusApi from './generated/index.js';
export { createClient as createLoculusHttpClient } from './generated/client/index.js';
