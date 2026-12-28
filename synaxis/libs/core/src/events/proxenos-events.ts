/**
 * The events Synaxis consumes from `proxenos.events`: a Recall.ai bot's
 * status and its media being ready. Types generated from
 * ../contracts/proxenos.asyncapi.yaml (`pnpm generate:api`). Local handlers
 * listen to `proxenos.<eventType>`.
 */
export type {
  MeetingBotStatusChanged,
  MeetingBotMediaReady,
} from './generated/proxenos-events.gen.js';

/** The Proxenos events Synaxis subscribes to. */
export const PROXENOS_SUBSCRIPTIONS = [
  'meeting-bot.status-changed',
  'meeting-bot.media-ready',
] as const;
