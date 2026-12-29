import { randomUUID } from 'node:crypto';

import {
  MeetingBotProvider,
  ProviderRefusedError,
  ProviderUnavailableError,
  type BotDispatch,
  type ProviderBotState,
  type ProviderMedia,
} from '@synaxis/bots';
import { MediaFiles, readLocal, type FileToStore } from '@synaxis/media';

/** The meeting bot provider, in memory: what was asked of it, and its answers. */
export class FakeBots extends MeetingBotProvider {
  liveTranscripts = true;
  connected = new Set<string>();
  /** What the next dispatches do. */
  next: 'ok' | 'refuse' | 'down' = 'ok';
  dispatched: BotDispatch[] = [];
  left: string[] = [];
  released: string[] = [];
  states = new Map<string, ProviderBotState>();
  mediaOf = new Map<string, ProviderMedia>();
  providerIds = new Map<string, string>();

  isConnected(organizationId: string): Promise<boolean> {
    return Promise.resolve(this.connected.has(organizationId));
  }

  dispatch(_organizationId: string, request: BotDispatch): Promise<string> {
    if (this.next === 'refuse') {
      return Promise.reject(new ProviderRefusedError('meeting link refused'));
    }
    if (this.next === 'down') {
      return Promise.reject(new ProviderUnavailableError('Proxenos is down'));
    }
    this.dispatched.push(request);
    const id = this.providerIds.get(request.botId) ?? randomUUID();
    this.providerIds.set(request.botId, id);
    return Promise.resolve(id);
  }

  status(_organizationId: string, botId: string) {
    return Promise.resolve(this.states.get(botId) ?? null);
  }

  leave(_organizationId: string, botId: string): Promise<void> {
    this.left.push(botId);
    return Promise.resolve();
  }

  media(_organizationId: string, botId: string): Promise<ProviderMedia> {
    return Promise.resolve(
      this.mediaOf.get(botId) ?? {
        video: null,
        audio: null,
        transcript: null,
        participantEvents: null,
      },
    );
  }

  release(_organizationId: string, botId: string): Promise<void> {
    this.released.push(botId);
    return Promise.resolve();
  }
}

/** Loculus's organization files, in memory. */
export class FakeMediaFiles extends MediaFiles {
  files = new Map<
    string,
    {
      organizationId: string;
      fileName: string;
      contentType: string;
      bytes: Buffer;
    }
  >();
  removed: string[] = [];
  fail = false;

  async store(organizationId: string, request: FileToStore): Promise<string> {
    if (this.fail) throw new Error('Loculus answered 503');
    const id = randomUUID();
    this.files.set(id, {
      organizationId,
      fileName: request.fileName,
      contentType: request.contentType,
      bytes: await readLocal(request.file),
    });
    return id;
  }

  download(_organizationId: string, fileId: string) {
    return Promise.resolve({
      url: `https://files.test/${fileId}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
  }

  remove(_organizationId: string, fileId: string): Promise<void> {
    this.removed.push(fileId);
    this.files.delete(fileId);
    return Promise.resolve();
  }
}
