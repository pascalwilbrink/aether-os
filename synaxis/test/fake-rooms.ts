import {
  RoomProvider,
  RoomWebhookRefusedError,
  type RoomPresence,
} from '@synaxis/meetings';

/** The room provider, in memory: rooms open, tokens signed, webhooks read. */
export class FakeRooms extends RoomProvider {
  available = true;
  url: string | null = 'wss://rooms.test';
  /** What opening the next room does. */
  next: 'ok' | 'down' = 'ok';
  opened = new Set<string>();
  closed: string[] = [];
  tokens: { roomName: string; identity: string; name: string }[] = [];

  open(roomName: string): Promise<void> {
    if (this.next === 'down') {
      return Promise.reject(new Error('LiveKit is down'));
    }
    this.opened.add(roomName);
    return Promise.resolve();
  }

  close(roomName: string): Promise<void> {
    this.opened.delete(roomName);
    this.closed.push(roomName);
    return Promise.resolve();
  }

  joinToken(roomName: string, identity: string, name: string) {
    this.tokens.push({ roomName, identity, name });
    return Promise.resolve(`token-for-${identity}`);
  }

  /** Signed when the header is `Bearer signed`; the body is the presence itself. */
  presence(body: string, authorization: string | undefined) {
    if (authorization !== 'Bearer signed') {
      return Promise.reject(new RoomWebhookRefusedError('bad signature'));
    }
    const event = JSON.parse(body) as Partial<RoomPresence> & {
      at?: string;
    };
    if (event.action !== 'joined' && event.action !== 'left') {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      ...event,
      at: new Date(event.at!),
    } as RoomPresence);
  }
}
