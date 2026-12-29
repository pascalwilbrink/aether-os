import type { ApiTypes } from '@synaxis/core';

/** What a provider is asked to send (docs/synaxis.md, Providers). */
export interface BotDispatch {
  botId: string;
  meetingId: string;
  meetingUrl: string;
  botName: string;
  joinAt: Date | null;
  capabilities: ApiTypes.BotCapability[];
  /** A bot with `live_transcript`: its live token, for the address the provider sends it to. */
  liveToken: string | null;
}

/** A status the provider reported, in Proxenos's words. */
export type ProviderBotStatus =
  | 'requested'
  | 'joining'
  | 'waiting_room'
  | 'in_call'
  | 'call_ended'
  | 'done'
  | 'failed';

export interface ProviderBotState {
  status: ProviderBotStatus;
  code: string | null;
  subCode: string | null;
}

/** An expiring link to one of the bot's media at the provider. */
export interface ProviderMediaLink {
  url: string;
  format: string;
}

export interface ProviderMedia {
  video: ProviderMediaLink | null;
  audio: ProviderMediaLink | null;
  transcript: ProviderMediaLink | null;
  participantEvents: ProviderMediaLink | null;
}

/** The provider refused (a link it can't join, the account refused). */
export class ProviderRefusedError extends Error {}

/** The provider (or Proxenos) didn't answer, or isn't configured. */
export class ProviderUnavailableError extends Error {}

/**
 * A meeting bot provider (docs/synaxis.md, Providers): Recall.ai through
 * Proxenos first (`ProxenosRecallBots`). Every call is for one
 * organization's account; dispatching is idempotent on the bot's ID.
 */
export abstract class MeetingBotProvider {
  readonly id = 'recall' as const;

  /** Whether it can send live transcripts here (Synaxis has a public address for them). */
  abstract readonly liveTranscripts: boolean;

  /** Whether the organization connected an account for it. */
  abstract isConnected(organizationId: string): Promise<boolean>;
  /** Sends the bot; its provider ID. */
  abstract dispatch(
    organizationId: string,
    request: BotDispatch,
  ): Promise<string>;
  /** Its status as the provider has it now, or null when it has none. */
  abstract status(
    organizationId: string,
    botId: string,
  ): Promise<ProviderBotState | null>;
  abstract leave(organizationId: string, botId: string): Promise<void>;
  abstract media(organizationId: string, botId: string): Promise<ProviderMedia>;
  /** Deletes the provider's copies of what the bot recorded. */
  abstract release(organizationId: string, botId: string): Promise<void>;
}
