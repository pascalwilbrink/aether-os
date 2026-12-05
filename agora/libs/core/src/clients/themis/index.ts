/**
 * Themis's HTTP API, generated from ../contracts/themis.openapi.yaml
 * (`pnpm generate:api`). Agora only calls `checkPolicyPin`, to check a new
 * version's pin (`HttpPolicyPinChecker`, libs/agents).
 */
export * as ThemisApi from './generated/index.js';
export { createClient as createThemisHttpClient } from './generated/client/index.js';
