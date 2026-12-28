/**
 * The events Synaxis consumes from `hephaestus.events`: a meeting's session
 * ending (closed, or idle). Types generated from
 * ../contracts/hephaestus.asyncapi.yaml (`pnpm generate:api`). Local
 * handlers listen to `hephaestus.<eventType>`.
 */
export type { SessionEnded } from './generated/hephaestus-events.gen.js';

/** The Hephaestus events Synaxis subscribes to. */
export const HEPHAESTUS_SUBSCRIPTIONS = ['session.ended'] as const;
