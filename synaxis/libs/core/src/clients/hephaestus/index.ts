/**
 * Hephaestus's HTTP API, generated from ../contracts/hephaestus.openapi.yaml
 * (`pnpm generate:api`): meetings' sessions, opened, given their people,
 * read and ended with Synaxis's own token (`platform:read`,
 * `platform:manage`), through `MeetingConversations` (libs/meetings).
 */
export * as HephaestusApi from './generated/index.js';
export { createClient as createHephaestusHttpClient } from './generated/client/index.js';
