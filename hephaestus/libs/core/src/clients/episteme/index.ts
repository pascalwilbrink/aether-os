/**
 * Episteme's HTTP API, generated from ../contracts/episteme.openapi.yaml
 * (`pnpm generate:api`): the concept tools reach it through the
 * `KnowledgeBase` port (libs/runner), with the task's own token.
 */
export * as EpistemeApi from './generated/index.js';
export { createClient as createEpistemeHttpClient } from './generated/client/index.js';
