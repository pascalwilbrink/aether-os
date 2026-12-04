/**
 * The events Initium publishes to `initium.events` (routing key = event
 * type). Types are generated from ../contracts/initium.asyncapi.yaml into
 * ./generated (`pnpm generate:api`); change the spec, not these types.
 * Local handlers listen to `initium.<eventType>`.
 */
export * from './generated/initium-events.gen.js';

import { INITIUM_EVENT_TYPES } from './generated/initium-events.gen.js';

/** Every Initium event in the spec goes to RabbitMQ. */
export const INITIUM_PUBLISHED_EVENTS: readonly string[] = INITIUM_EVENT_TYPES;
