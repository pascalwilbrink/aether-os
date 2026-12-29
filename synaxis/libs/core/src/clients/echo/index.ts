/**
 * Echo's HTTP API, generated from ../contracts/echo.openapi.yaml
 * (`pnpm generate:api`): a room's transcriber, started and stopped with
 * Synaxis's own token (`platform:manage`), through `RoomTranscriber`
 * (libs/meetings).
 */
export * as EchoApi from './generated/index.js';
export { createClient as createEchoHttpClient } from './generated/client/index.js';
