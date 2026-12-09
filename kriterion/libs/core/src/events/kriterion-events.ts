/**
 * The events Kriterion publishes to `kriterion.events` (routing key = event
 * type). Types are generated from ../contracts/kriterion.asyncapi.yaml into
 * ./generated (`pnpm generate:api`); change the spec, not these types.
 * Local handlers listen to `kriterion.<eventType>`.
 */
export * from './generated/kriterion-events.gen.js';

import { KRITERION_EVENT_TYPES } from './generated/kriterion-events.gen.js';

/** Every Kriterion event in the spec goes to RabbitMQ. */
export const KRITERION_PUBLISHED_EVENTS: readonly string[] =
  KRITERION_EVENT_TYPES;
