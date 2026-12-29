import { Logger } from '@nestjs/common';

import {
  createProxenosHttpClient,
  fetchFailure,
  ProxenosApi,
  type ServiceTokens,
} from '@synaxis/core';

import {
  MeetingBotProvider,
  ProviderRefusedError,
  ProviderUnavailableError,
  type BotDispatch,
  type ProviderBotState,
  type ProviderMedia,
} from './meeting-bot-provider.js';

interface Answer<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * Recall.ai's bots through Proxenos's platform API, with Synaxis's own
 * token: Proxenos holds the organization's key and turns Recall's webhooks
 * into `meeting-bot.*` events; Synaxis never talks to Recall.ai itself.
 */
export class ProxenosRecallBots extends MeetingBotProvider {
  private readonly logger = new Logger(ProxenosRecallBots.name);
  private readonly client: ReturnType<typeof createProxenosHttpClient>;

  readonly liveTranscripts: boolean;

  /**
   * `publicUrl`: Synaxis's own address as Recall reaches it, where its live
   * transcripts go (`/v1/recall/realtime/{botId}/?token=`, the trailing
   * slash Recall needs before the query); none without it.
   */
  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    private readonly publicUrl: string | null = null,
    timeoutMs = 15_000,
  ) {
    super();
    this.liveTranscripts = publicUrl !== null;
    this.client = createProxenosHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async isConnected(organizationId: string): Promise<boolean> {
    const answer = await this.call(() =>
      ProxenosApi.getRecallConnection({
        client: this.client,
        path: { organizationId },
      }),
    );
    return this.ok(answer).connected;
  }

  async dispatch(organizationId: string, request: BotDispatch) {
    const answer = await this.call(() =>
      ProxenosApi.createMeetingBot({
        client: this.client,
        path: { organizationId },
        body: {
          botId: request.botId,
          meetingId: request.meetingId,
          meetingUrl: request.meetingUrl,
          botName: request.botName,
          joinAt: request.joinAt?.toISOString() ?? null,
          capabilities: request.capabilities.filter(
            (capability) => capability !== 'live_transcript',
          ),
          realtimeTranscriptUrl: this.realtimeUrl(request),
        },
      }),
    );
    if (answer.response.status === 409) {
      throw new ProviderRefusedError(detailOf(answer.error) ?? 'Refused');
    }
    return this.ok(answer).providerBotId;
  }

  /** Where Recall sends a bot's live transcript, or null. */
  realtimeUrl(request: BotDispatch): string | null {
    if (!this.publicUrl || !request.liveToken) return null;
    if (!request.capabilities.includes('live_transcript')) return null;
    const url = new URL(
      `/v1/recall/realtime/${encodeURIComponent(request.botId)}/`,
      this.publicUrl,
    );
    url.searchParams.set('token', request.liveToken);
    return url.toString();
  }

  async status(
    organizationId: string,
    botId: string,
  ): Promise<ProviderBotState | null> {
    const answer = await this.call(() =>
      ProxenosApi.getMeetingBot({
        client: this.client,
        path: { organizationId, botId },
      }),
    );
    if (answer.response.status === 404) return null;
    const bot = this.ok(answer);
    return { status: bot.status, code: bot.code, subCode: bot.subCode };
  }

  async leave(organizationId: string, botId: string): Promise<void> {
    const answer = await this.call(() =>
      ProxenosApi.leaveMeetingBot({
        client: this.client,
        path: { organizationId, botId },
      }),
    );
    if (!answer.response.ok && answer.response.status !== 404) {
      this.fail(answer.response.status);
    }
  }

  async media(organizationId: string, botId: string): Promise<ProviderMedia> {
    const media = this.ok(
      await this.call(() =>
        ProxenosApi.getMeetingBotMedia({
          client: this.client,
          path: { organizationId, botId },
        }),
      ),
    );
    const link = (value: { url: string; format: string } | null) =>
      value ? { url: value.url, format: value.format } : null;
    return {
      video: link(media.video),
      audio: link(media.audio),
      transcript: link(media.transcript),
      participantEvents: link(media.participantEvents),
    };
  }

  async release(organizationId: string, botId: string): Promise<void> {
    const answer = await this.call(() =>
      ProxenosApi.deleteMeetingBotMedia({
        client: this.client,
        path: { organizationId, botId },
      }),
    );
    if (!answer.response.ok && answer.response.status !== 404) {
      this.fail(answer.response.status);
    }
  }

  private ok<T>(answer: Answer<T> & { response: Response }): T {
    if (!answer.response.ok || answer.data === undefined) {
      this.fail(answer.response.status);
    }
    return answer.data as T;
  }

  private fail(status: number): never {
    this.logger.warn(`Proxenos answered ${status}`);
    throw new ProviderUnavailableError(`Proxenos answered ${status}`);
  }

  private async call<T>(
    request: () => Promise<Answer<T>>,
  ): Promise<Answer<T> & { response: Response }> {
    let refreshed = false;
    for (;;) {
      const answer = await request().catch((error: unknown): Answer<T> => ({
        error,
      }));
      const response = answer.response;
      if (!response) {
        const reason = fetchFailure(answer.error);
        this.logger.warn(`Proxenos didn't answer: ${reason}`);
        throw new ProviderUnavailableError(reason);
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      return { ...answer, response };
    }
  }
}

/** Without `PROXENOS_URL`: no organization has a provider. */
export class UnconfiguredMeetingBotProvider extends MeetingBotProvider {
  readonly liveTranscripts = false;
  isConnected(): Promise<boolean> {
    return Promise.resolve(false);
  }
  dispatch(): Promise<string> {
    return Promise.reject(
      new ProviderUnavailableError('PROXENOS_URL is not set'),
    );
  }
  status(): Promise<ProviderBotState | null> {
    return Promise.reject(
      new ProviderUnavailableError('PROXENOS_URL is not set'),
    );
  }
  leave(): Promise<void> {
    return Promise.reject(
      new ProviderUnavailableError('PROXENOS_URL is not set'),
    );
  }
  media(): Promise<ProviderMedia> {
    return Promise.reject(
      new ProviderUnavailableError('PROXENOS_URL is not set'),
    );
  }
  release(): Promise<void> {
    return Promise.reject(
      new ProviderUnavailableError('PROXENOS_URL is not set'),
    );
  }
}

function detailOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'detail' in error
    ? String((error as { detail: unknown }).detail)
    : undefined;
}
