/**
 * Recall.ai's bot API (`../../docs/synaxis.md`, Providers), the only place
 * in Aether-os that knows its shapes: `HttpRecallApi` speaks Recall's REST
 * API, tests use a fake. Every call takes the organization's own account.
 */

/** An organization's Recall.ai account. */
export interface RecallAccount {
  /** `us-east-1`, `us-west-2`, `eu-central-1`, `ap-northeast-1`. */
  region: string;
  apiKey: string;
}

export interface RecallBotRequest {
  meetingUrl: string;
  botName: string;
  joinAt: Date | null;
  recordVideo: boolean;
  recordAudio: boolean;
  transcribe: boolean;
  /**
   * Where Recall sends the transcript while the call runs (Synaxis's live
   * transcripts): low-latency streaming transcription, its
   * `transcript.data` events to this URL. Null for none.
   */
  realtimeTranscriptUrl: string | null;
  /** Brought back by Recall's webhooks. */
  metadata: Record<string, string>;
  /** Recall's `Idempotency-Key`: a retried request never sends two bots. */
  idempotencyKey: string;
}

/** A status Recall reported: its code (`in_call_recording`), reason, when. */
export interface RecallStatus {
  code: string;
  subCode: string | null;
  at: Date;
}

export interface RecallMediaLink {
  url: string;
  format: string;
  expiresAt: Date | null;
}

export interface RecallBot {
  id: string;
  /** Its latest status, when it has one. */
  status: RecallStatus | null;
  media: {
    video: RecallMediaLink | null;
    audio: RecallMediaLink | null;
    transcript: RecallMediaLink | null;
    participantEvents: RecallMediaLink | null;
  };
}

/** Recall refused the request (a 4xx): a link it can't join, a bad key. */
export class RecallRefusedError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`Recall.ai refused the request (${status}): ${detail}`);
  }
}

/** Recall didn't answer, or answered with a 5xx or a 429. */
export class RecallUnavailableError extends Error {}

export abstract class RecallApi {
  /** Whether Recall accepts the key (lists one bot with it). */
  abstract checkKey(account: RecallAccount): Promise<boolean>;
  abstract createBot(
    account: RecallAccount,
    request: RecallBotRequest,
  ): Promise<RecallBot>;
  /** Null when Recall doesn't know it. */
  abstract getBot(
    account: RecallAccount,
    id: string,
  ): Promise<RecallBot | null>;
  abstract leaveCall(account: RecallAccount, id: string): Promise<void>;
  abstract deleteMedia(account: RecallAccount, id: string): Promise<void>;
}

/**
 * A Recall status code in Aether-os's words, or null for one that changes
 * nothing (`recording_permission_allowed`, codes Recall adds later).
 */
export type MeetingBotStatus =
  'joining' | 'waiting_room' | 'in_call' | 'call_ended' | 'done' | 'failed';

export function statusOfCode(code: string): MeetingBotStatus | null {
  switch (code) {
    case 'joining_call':
      return 'joining';
    case 'in_waiting_room':
      return 'waiting_room';
    case 'in_call_not_recording':
    case 'in_call_recording':
      return 'in_call';
    case 'call_ended':
      return 'call_ended';
    case 'done':
      return 'done';
    case 'fatal':
    case 'recording_permission_denied':
      return 'failed';
    default:
      return null;
  }
}

/** The order statuses move in: a late `joining` after `in_call` is ignored. */
export const STATUS_RANK: Record<MeetingBotStatus | 'requested', number> = {
  requested: 0,
  joining: 1,
  waiting_room: 2,
  in_call: 3,
  call_ended: 4,
  done: 5,
  failed: 5,
};
