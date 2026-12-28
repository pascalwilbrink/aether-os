/**
 * The events Synaxis publishes to `synaxis.events` (routing key = event
 * type). Types are generated from ../contracts/synaxis.asyncapi.yaml into
 * ./generated (`pnpm generate:api`); change the spec, not these types.
 * Local handlers listen to `synaxis.<eventType>`.
 */
export * from './generated/synaxis-events.gen.js';

import { SYNAXIS_EVENT_TYPES } from './generated/synaxis-events.gen.js';

/** Every Synaxis event in the spec goes to RabbitMQ. */
export const SYNAXIS_PUBLISHED_EVENTS: readonly string[] = SYNAXIS_EVENT_TYPES;
