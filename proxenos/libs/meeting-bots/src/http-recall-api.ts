import {
  RecallApi,
  RecallRefusedError,
  RecallUnavailableError,
  type RecallAccount,
  type RecallBot,
  type RecallBotRequest,
  type RecallMediaLink,
} from './recall-api.js';

/** Recall's bot as its API returns it (the parts read here). */
interface RecallBotBody {
  id: string;
  status_changes?: {
    code?: string;
    sub_code?: string | null;
    created_at?: string;
  }[];
  recordings?: {
    media_shortcuts?: Record<
      string,
      | {
          data?: {
            download_url?: string | null;
            participant_events_download_url?: string | null;
          } | null;
        }
      | null
      | undefined
    >;
  }[];
}

const TIMEOUT_MS = 15_000;

/**
 * `RecallApi` over Recall.ai's REST API (v1): `https://<region>.recall.ai`,
 * or `baseUrl` for every organization (a test double). `Authorization: Token
 * <key>`; creating a bot sends Recall's `Idempotency-Key`.
 */
export class HttpRecallApi extends RecallApi {
  constructor(private readonly baseUrl?: string) {
    super();
  }

  async checkKey(account: RecallAccount): Promise<boolean> {
    const response = await this.request(
      account,
      'GET',
      '/api/v1/bot/?page_size=1',
      {
        allow: [401, 403],
      },
    );
    return response.ok;
  }

  async createBot(
    account: RecallAccount,
    request: RecallBotRequest,
  ): Promise<RecallBot> {
    const recordingConfig: Record<string, unknown> = { participant_events: {} };
    if (request.transcribe) {
      // Live, Recall's low-latency mode (1 to 3 seconds; English only);
      // otherwise its accurate one, which arrives minutes late.
      recordingConfig.transcript = {
        provider: {
          recallai_streaming: request.realtimeTranscriptUrl
            ? { mode: 'prioritize_low_latency', language_code: 'en' }
            : { mode: 'prioritize_accuracy' },
        },
        diarization: { use_separate_streams_when_available: true },
      };
      if (request.realtimeTranscriptUrl) {
        recordingConfig.realtime_endpoints = [
          {
            type: 'webhook',
            url: request.realtimeTranscriptUrl,
            events: ['transcript.data'],
          },
        ];
      }
    }
    // Recall records mixed video unless told not to.
    recordingConfig.video_mixed_mp4 = request.recordVideo ? {} : null;
    if (request.recordAudio) recordingConfig.audio_mixed_mp3 = {};
    const body = {
      meeting_url: request.meetingUrl,
      bot_name: request.botName,
      ...(request.joinAt && request.joinAt.getTime() > Date.now() + 60_000
        ? { join_at: request.joinAt.toISOString() }
        : {}),
      metadata: request.metadata,
      recording_config: recordingConfig,
    };
    const response = await this.request(account, 'POST', '/api/v1/bot/', {
      body,
      headers: { 'idempotency-key': request.idempotencyKey },
    });
    return toBot((await response.json()) as RecallBotBody);
  }

  async getBot(account: RecallAccount, id: string): Promise<RecallBot | null> {
    const response = await this.request(
      account,
      'GET',
      `/api/v1/bot/${encodeURIComponent(id)}/`,
      { allow: [404] },
    );
    if (response.status === 404) return null;
    return toBot((await response.json()) as RecallBotBody);
  }

  async leaveCall(account: RecallAccount, id: string): Promise<void> {
    // A bot that already left answers 400 or 404: it's gone either way.
    await this.request(
      account,
      'POST',
      `/api/v1/bot/${encodeURIComponent(id)}/leave_call/`,
      { allow: [400, 404] },
    );
  }

  async deleteMedia(account: RecallAccount, id: string): Promise<void> {
    await this.request(
      account,
      'POST',
      `/api/v1/bot/${encodeURIComponent(id)}/delete_media/`,
      { allow: [400, 404] },
    );
  }

  private async request(
    account: RecallAccount,
    method: string,
    path: string,
    init: {
      body?: unknown;
      headers?: Record<string, string>;
      allow?: number[];
    } = {},
  ): Promise<Response> {
    const base = this.baseUrl ?? `https://${account.region}.recall.ai`;
    let response: Response;
    try {
      response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          authorization: `Token ${account.apiKey}`,
          accept: 'application/json',
          ...(init.body === undefined
            ? {}
            : { 'content-type': 'application/json' }),
          ...init.headers,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new RecallUnavailableError(
        `Recall.ai can't be reached: ${(error as Error).message}`,
      );
    }
    if (response.ok || init.allow?.includes(response.status)) return response;
    if (response.status === 429 || response.status >= 500) {
      throw new RecallUnavailableError(`Recall.ai answered ${response.status}`);
    }
    const detail = (await response.text().catch(() => '')).slice(0, 500);
    throw new RecallRefusedError(
      response.status,
      detail || response.statusText,
    );
  }
}

function link(
  url: string | null | undefined,
  format: string,
): RecallMediaLink | null {
  return url ? { url, format, expiresAt: null } : null;
}

function toBot(body: RecallBotBody): RecallBot {
  const changes = body.status_changes ?? [];
  const last = changes.at(-1);
  const shortcuts = body.recordings?.at(-1)?.media_shortcuts ?? {};
  return {
    id: body.id,
    status: last?.code
      ? {
          code: last.code,
          subCode: last.sub_code ?? null,
          at: last.created_at ? new Date(last.created_at) : new Date(),
        }
      : null,
    media: {
      video: link(shortcuts.video_mixed?.data?.download_url, 'mp4'),
      audio: link(shortcuts.audio_mixed?.data?.download_url, 'mp3'),
      transcript: link(shortcuts.transcript?.data?.download_url, 'json'),
      participantEvents: link(
        shortcuts.participant_events?.data?.participant_events_download_url,
        'json',
      ),
    },
  };
}
