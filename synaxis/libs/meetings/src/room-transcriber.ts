import { Logger } from '@nestjs/common';

import {
  createEchoHttpClient,
  EchoApi,
  fetchFailure,
  type ServiceTokens,
} from '@synaxis/core';

/** What Echo needs to transcribe one room (docs/synaxis.md, Live transcripts and rooms). */
export interface RoomTranscription {
  transcriptionId: string;
  organizationId: string;
  meetingId: string;
  channelId: string;
  room: { url: string; name: string; token: string };
  /** What segments' times count from: the channel's start. */
  originAt: Date;
  language: string | null;
}

/** How long after a room closed Echo's last batch is waited for. */
export const ROOM_TRANSCRIPT_GRACE_MS = 30_000;

/** The transcriber refused the request, or didn't answer: asked again later. */
export class RoomTranscriberError extends Error {}

/**
 * Whoever transcribes rooms (Echo): asked to start when a room is live
 * and its lease lapsed, and to stop when the room closes. What it hears
 * comes back as live segments (`postRoomLiveSegments`).
 */
export abstract class RoomTranscriber {
  abstract readonly available: boolean;
  abstract start(request: RoomTranscription): Promise<void>;
  /** Stops a transcription; one gone already is nothing. */
  abstract stop(transcriptionId: string): Promise<void>;
}

type Answer<T> = { data?: T; error?: unknown; response?: Response };

/** Echo's API, with Synaxis's own token (`platform:manage`). */
export class EchoTranscriber extends RoomTranscriber {
  readonly available = true;
  private readonly logger = new Logger(EchoTranscriber.name);
  private readonly client: ReturnType<typeof createEchoHttpClient>;

  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    timeoutMs = 10_000,
  ) {
    super();
    this.client = createEchoHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async start(request: RoomTranscription): Promise<void> {
    const answer = await this.call(() =>
      EchoApi.startTranscription({
        client: this.client,
        body: { ...request, originAt: request.originAt.toISOString() },
      }),
    );
    if (!answer.response.ok) {
      throw new RoomTranscriberError(`Echo answered ${answer.response.status}`);
    }
  }

  async stop(transcriptionId: string): Promise<void> {
    const answer = await this.call(() =>
      EchoApi.stopTranscription({
        client: this.client,
        path: { transcriptionId },
      }),
    );
    if (!answer.response.ok && answer.response.status !== 404) {
      throw new RoomTranscriberError(`Echo answered ${answer.response.status}`);
    }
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
        this.logger.warn(`Echo didn't answer: ${reason}`);
        throw new RoomTranscriberError(reason);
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

/** Without `ECHO_URL`: rooms aren't transcribed. */
export class UnconfiguredRoomTranscriber extends RoomTranscriber {
  readonly available = false;
  start(): Promise<void> {
    return Promise.reject(new RoomTranscriberError('ECHO_URL is not set'));
  }
  stop(): Promise<void> {
    return Promise.resolve();
  }
}
