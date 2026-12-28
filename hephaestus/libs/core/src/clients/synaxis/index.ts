/**
 * Synaxis's HTTP API, generated from ../contracts/synaxis.openapi.yaml
 * (`pnpm generate:api`): the meeting tools reach it through the
 * `KnowledgeBase` port (libs/runner), with the task's own token.
 */
export * as SynaxisApi from './generated/index.js';
export { createClient as createSynaxisHttpClient } from './generated/client/index.js';
