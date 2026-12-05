/**
 * The events Themis publishes to `themis.events` (routing key = event
 * type). Types are generated from ../contracts/themis.asyncapi.yaml into
 * ./generated (`pnpm generate:api`); change the spec, not these types.
 * Local handlers listen to `themis.<eventType>`.
 */
export * from './generated/themis-events.gen.js';

import { THEMIS_EVENT_TYPES } from './generated/themis-events.gen.js';

/** Every Themis event in the spec goes to RabbitMQ. */
export const THEMIS_PUBLISHED_EVENTS: readonly string[] = THEMIS_EVENT_TYPES;
