/**
 * Loculus's HTTP API, generated from ../contracts/loculus.openapi.yaml
 * (`pnpm generate:api`). Episteme keeps attachments as the organization's
 * files (`/v1/organizations/{id}/files`, its own token with `files:manage`),
 * through the `AttachmentFiles` interface (libs/knowledge).
 */
export * as LoculusApi from './generated/index.js';
export { createClient as createLoculusHttpClient } from './generated/client/index.js';
