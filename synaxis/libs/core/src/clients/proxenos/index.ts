/**
 * Proxenos's HTTP API, generated from ../contracts/proxenos.openapi.yaml
 * (`pnpm generate:api`): the meeting bots Synaxis sends with its own token
 * (`platform:read`, `platform:manage`), through `MeetingBotProvider`
 * (libs/bots).
 */
export * as ProxenosApi from './generated/index.js';
export { createClient as createProxenosHttpClient } from './generated/client/index.js';
