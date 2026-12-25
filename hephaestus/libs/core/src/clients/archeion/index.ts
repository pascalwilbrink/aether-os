/**
 * Archeion's HTTP API, generated from ../contracts/archeion.openapi.yaml
 * (`pnpm generate:api`): a task's scaffold checked and pinned when it's
 * created (`ScaffoldPins`, libs/tasks) with Hephaestus's own token, and
 * rendered into the task's project when it runs (`Scaffolds`, libs/runner)
 * with the task's.
 */
export * as ArcheionApi from './generated/index.js';
export { createClient as createArcheionHttpClient } from './generated/client/index.js';
