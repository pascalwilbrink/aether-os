/**
 * The events Archeion publishes to `archeion.events` (routing key = event
 * type). Types are generated from ../contracts/archeion.asyncapi.yaml into
 * ./generated (`pnpm generate:api`); change the spec, not these types.
 * Local handlers listen to `archeion.<eventType>`.
 */
export * from './generated/archeion-events.gen.js';

import { ARCHEION_EVENT_TYPES } from './generated/archeion-events.gen.js';

/** Every Archeion event in the spec goes to RabbitMQ. */
export const ARCHEION_PUBLISHED_EVENTS: readonly string[] =
  ARCHEION_EVENT_TYPES;
