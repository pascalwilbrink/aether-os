import {
  RoomTranscriber,
  RoomTranscriberError,
  type RoomTranscription,
  RoomProvider,
  RoomWebhookRefusedError,
  type RoomRecordingState,
  type RoomWebhookEvent,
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
  recordable = true;
  /** What starting the next recording does. */
  nextRecording: 'ok' | 'down' = 'ok';
  /** Recordings started, by egress ID. */
  recordings = new Map<
    string,
    {
      roomName: string;
      audioOnly: boolean;
      key: string;
      state: RoomRecordingState;
    }
  >();

  startRecording(
    roomName: string,
    options: { audioOnly: boolean; key: string },
  ): Promise<string> {
    if (this.nextRecording === 'down') {
      return Promise.reject(new Error('Egress is down'));
    }
    const egressId = `EG_${this.recordings.size + 1}`;
    this.recordings.set(egressId, {
      roomName,
      ...options,
      state: { status: 'active' },
    });
    return Promise.resolve(egressId);
  }

  recordingState(egressId: string): Promise<RoomRecordingState> {
    return Promise.resolve(
      this.recordings.get(egressId)?.state ?? {
        status: 'failed',
        error: 'unknown',
      },
    );
  }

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

  listenToken(roomName: string, identity: string) {
    this.tokens.push({ roomName, identity, name: '' });
    return Promise.resolve(`listen-token-for-${identity}`);
  }

  joinToken(roomName: string, identity: string, name: string) {
    this.tokens.push({ roomName, identity, name });
    return Promise.resolve(`token-for-${identity}`);
  }

  /**
   * Signed when the header is `Bearer signed`; the body is the presence
   * itself, or `{ egressEnded }`.
   */
  webhook(
    body: string,
    authorization: string | undefined,
  ): Promise<RoomWebhookEvent | null> {
    if (authorization !== 'Bearer signed') {
      return Promise.reject(new RoomWebhookRefusedError('bad signature'));
    }
    const event = JSON.parse(body) as Record<string, unknown>;
    if (typeof event.egressEnded === 'string') {
      return Promise.resolve({
        kind: 'recording_ended',
        egressId: event.egressEnded,
      });
    }
    if (event.action !== 'joined' && event.action !== 'left') {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      ...event,
      kind: 'presence',
      at: new Date(event.at as string),
    } as RoomWebhookEvent);
  }
}

/** Echo, in memory: the transcriptions asked for and stopped. */
export class FakeTranscriber extends RoomTranscriber {
  available = true;
  /** What starting the next transcription does. */
  next: 'ok' | 'down' = 'ok';
  started: RoomTranscription[] = [];
  stopped: string[] = [];

  start(request: RoomTranscription): Promise<void> {
    if (this.next === 'down') {
      return Promise.reject(new RoomTranscriberError('Echo is down'));
    }
    this.started.push(request);
    return Promise.resolve();
  }

  stop(transcriptionId: string): Promise<void> {
    this.stopped.push(transcriptionId);
    return Promise.resolve();
  }
}
