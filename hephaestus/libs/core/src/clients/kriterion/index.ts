/**
 * Kriterion's HTTP API, generated from ../contracts/kriterion.openapi.yaml
 * (`pnpm generate:api`): evaluator versions pinned on tasks
 * (`EvaluatorPins`, libs/tasks) with Hephaestus's own token, and judgements
 * for `judge` checks (`Judges`, libs/runner) with the task's.
 */
export * as KriterionApi from './generated/index.js';
export { createClient as createKriterionHttpClient } from './generated/client/index.js';
