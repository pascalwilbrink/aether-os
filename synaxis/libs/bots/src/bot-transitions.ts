import type { ApiTypes } from '@synaxis/core';

import type { ProviderBotState } from './meeting-bot-provider.js';

export type BotStatus = ApiTypes.BotStatus;

/** A bot that may still change (docs/synaxis.md, Bots). */
export const ACTIVE_BOT_STATUSES: BotStatus[] = [
  'requested',
  'dispatching',
  'joining',
  'waiting_room',
  'in_call',
];

export const isActiveBot = (status: BotStatus) =>
  ACTIVE_BOT_STATUSES.includes(status);

const RANK: Record<BotStatus, number> = {
  requested: 0,
  dispatching: 1,
  joining: 2,
  waiting_room: 3,
  in_call: 4,
  left: 5,
  failed: 5,
  cancelled: 5,
};

/** How long a bot may stay joining or in the waiting room before it's asked about (ms). */
export const STATUS_TIMEOUT_MS: Partial<Record<BotStatus, number>> = {
  joining: 10 * 60_000,
  waiting_room: 15 * 60_000,
};

/** How much later a bot whose provider was asked about it is failed (ms). */
export const AFTER_CHECK_MS = 5 * 60_000;

/** Dispatching is retried until the meeting's start plus this (ms). */
export const DISPATCH_WINDOW_MS = 10 * 60_000;

/**
 * A bot is dispatched this long before its meeting's scheduled start (ms):
 * Recall.ai only guarantees a bot joins on time when it's scheduled (its
 * `join_at`) at least 10 minutes ahead.
 */
export const DISPATCH_LEAD_MS = 15 * 60_000;

/** Backoff of a dispatch the provider didn't answer: 10 s, doubled. */
export const dispatchBackoffMs = (attempts: number) =>
  Math.min(10_000 * 2 ** Math.max(0, attempts - 1), 5 * 60_000);

/** Backoff of fetching a bot's media: 30 s, doubled; given up after 6. */
export const MEDIA_ATTEMPTS = 6;
export const mediaBackoffMs = (attempts: number) =>
  Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 30 * 60_000);

export interface BotMove {
  status: BotStatus;
  failure: { reason: ApiTypes.BotFailureReason; detail: string | null } | null;
}

/**
 * Where a provider's status moves a bot, or null when it doesn't move it
 * forward (a late `joining` after `in_call`, anything after it finished).
 */
export function moveFor(
  current: BotStatus,
  reported: ProviderBotState,
): BotMove | null {
  const next = statusFor(reported);
  if (!next) return null;
  if (!isActiveBot(current)) return null;
  if (RANK[next] <= RANK[current]) return null;
  return {
    status: next,
    failure: next === 'failed' ? failureFor(reported) : null,
  };
}

function statusFor(reported: ProviderBotState): BotStatus | null {
  switch (reported.status) {
    case 'joining':
      return 'joining';
    case 'waiting_room':
      return 'waiting_room';
    case 'in_call':
      return 'in_call';
    case 'call_ended':
    case 'done':
      return 'left';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}

/** Why a provider failed a bot, from Recall.ai's sub-codes. */
export function failureFor(reported: ProviderBotState): {
  reason: ApiTypes.BotFailureReason;
  detail: string | null;
} {
  const sub = reported.subCode ?? '';
  const detail =
    [reported.code, reported.subCode].filter(Boolean).join(': ') || null;
  if (/waiting_room|not_admitted|denied_entry/.test(sub)) {
    return { reason: 'not_admitted', detail };
  }
  if (
    /meeting_not_found|meeting_link|invalid_meeting|meeting_not_started|meeting_ended/.test(
      sub,
    )
  ) {
    return { reason: 'meeting_not_found', detail };
  }
  if (/kicked|removed/.test(sub)) return { reason: 'removed', detail };
  if (/timeout/.test(sub)) return { reason: 'timeout', detail };
  return { reason: 'provider_refused', detail };
}

/** The capabilities a meeting's retention allows a notes bot by default. */
export function defaultCapabilities(
  retention: ApiTypes.Retention,
): ApiTypes.BotCapability[] {
  const capabilities: ApiTypes.BotCapability[] = ['transcribe'];
  if (retention === 'audio' || retention === 'video') {
    capabilities.push('record_audio');
  }
  if (retention === 'video') capabilities.push('record_video');
  return capabilities;
}

/** The least retention a set of capabilities needs. */
export function retentionNeeded(
  capabilities: ApiTypes.BotCapability[],
): ApiTypes.Retention {
  if (capabilities.includes('record_video')) return 'video';
  if (capabilities.includes('record_audio')) return 'audio';
  return 'transcript';
}
