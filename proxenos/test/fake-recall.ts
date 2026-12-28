import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A bot as the fake keeps it. */
interface Bot {
  id: string;
  body: Record<string, unknown>;
  idempotencyKey: string | null;
  statuses: { code: string; sub_code: string | null; created_at: string }[];
  left: boolean;
  mediaDeleted: boolean;
}

/**
 * Recall.ai's bot API in the test process (test/setup.ts points
 * `RECALL_API_URL` at it): creating bots (idempotent on the key), reading
 * one with its status changes and media shortcuts, leaving, deleting media.
 * `GOOD_KEY` is the only key it accepts.
 */
export class FakeRecall {
  static readonly GOOD_KEY = 'recall-key-good-1234';
  url = '';
  bots = new Map<string, Bot>();
  requests: { method: string; path: string; authorization: string | null }[] =
    [];
  /** Answer every call with 503. */
  down = false;
  private server?: Server;
  private next = 1;

  reset(): void {
    this.bots.clear();
    this.requests = [];
    this.down = false;
  }

  /** Adds a status change to a bot (what Recall's webhooks also say). */
  report(id: string, code: string, subCode: string | null = null): void {
    this.bots.get(id)?.statuses.push({
      code,
      sub_code: subCode,
      created_at: new Date().toISOString(),
    });
  }

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      void this.handle(request).then(({ status, body }) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(body === undefined ? '' : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, resolve));
    this.url = `http://localhost:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  private async handle(
    request: IncomingMessage,
  ): Promise<{ status: number; body?: unknown }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const path = request.url ?? '/';
    const authorization = request.headers.authorization ?? null;
    this.requests.push({
      method: request.method ?? 'GET',
      path,
      authorization,
    });
    if (this.down) return { status: 503, body: { detail: 'down' } };
    if (authorization !== `Token ${FakeRecall.GOOD_KEY}`) {
      return { status: 401, body: { detail: 'Invalid token.' } };
    }
    if (request.method === 'GET' && path.startsWith('/api/v1/bot/?')) {
      return { status: 200, body: { results: [] } };
    }
    if (request.method === 'POST' && path === '/api/v1/bot/') {
      const key = (request.headers['idempotency-key'] as string) ?? null;
      const existing = [...this.bots.values()].find(
        (bot) => key && bot.idempotencyKey === key,
      );
      if (existing) return { status: 201, body: this.view(existing) };
      const body = JSON.parse(raw) as Record<string, unknown>;
      if (String(body.meeting_url).includes('unjoinable')) {
        return { status: 400, body: { meeting_url: ['Invalid meeting URL.'] } };
      }
      const bot: Bot = {
        id: `bot-${this.next++}`,
        body,
        idempotencyKey: key,
        statuses: [],
        left: false,
        mediaDeleted: false,
      };
      this.bots.set(bot.id, bot);
      return { status: 201, body: this.view(bot) };
    }
    const match =
      /^\/api\/v1\/bot\/([^/]+)\/(leave_call\/|delete_media\/)?$/.exec(path);
    const bot = match ? this.bots.get(decodeURIComponent(match[1])) : undefined;
    if (!bot) return { status: 404, body: { detail: 'Not found.' } };
    if (request.method === 'GET' && !match![2]) {
      return { status: 200, body: this.view(bot) };
    }
    if (request.method === 'POST' && match![2] === 'leave_call/') {
      bot.left = true;
      return { status: 200, body: this.view(bot) };
    }
    if (request.method === 'POST' && match![2] === 'delete_media/') {
      bot.mediaDeleted = true;
      return { status: 200, body: {} };
    }
    return { status: 405 };
  }

  private view(bot: Bot) {
    const done = bot.statuses.some((status) => status.code === 'done');
    const shortcut = (name: string) =>
      done && !bot.mediaDeleted
        ? { data: { download_url: `${this.url}/media/${bot.id}/${name}` } }
        : null;
    return {
      id: bot.id,
      metadata: bot.body.metadata,
      status_changes: bot.statuses,
      recordings: done
        ? [
            {
              media_shortcuts: {
                video_mixed: shortcut('video.mp4'),
                audio_mixed: shortcut('audio.mp3'),
                transcript: shortcut('transcript.json'),
                // Recall's participant events carry several links.
                participant_events:
                  done && !bot.mediaDeleted
                    ? {
                        data: {
                          participant_events_download_url: `${this.url}/media/${bot.id}/participants.json`,
                        },
                      }
                    : null,
              },
            },
          ]
        : [],
    };
  }
}

/** This test file's Recall.ai. */
export const recall = await new FakeRecall().start();
