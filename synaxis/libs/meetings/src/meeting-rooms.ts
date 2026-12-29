import { Logger } from '@nestjs/common';
import {
  AccessToken,
  EgressClient,
  EgressStatus,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  WebhookReceiver,
} from 'livekit-server-sdk';

/** Someone joining or leaving a room, from the room provider's webhook. */
export interface RoomPresence {
  /** The provider's event ID: the same delivery twice adds nothing. */
  eventId: string;
  action: 'joined' | 'left';
  roomName: string;
  identity: string;
  name: string;
  at: Date;
}

/** A room's recording (egress) finished, one way or another. */
export interface RoomRecordingEnded {
  egressId: string;
}

/** What a webhook says, for Synaxis: someone came or went, or a recording ended. */
export type RoomWebhookEvent =
  | ({ kind: 'presence' } & RoomPresence)
  | ({ kind: 'recording_ended' } & RoomRecordingEnded);

/** Where a room's recording is, as the provider sees it. */
export type RoomRecordingState =
  | { status: 'active' }
  | { status: 'complete' }
  | { status: 'failed'; error: string };

/** A webhook whose signature isn't the provider's. */
export class RoomWebhookRefusedError extends Error {}

/**
 * The rooms Aether-os hosts (`aether_room` channels, docs/synaxis.md, Live
 * transcripts and rooms): opening and closing them, signing join tokens,
 * and reading the provider's webhooks.
 */
export abstract class RoomProvider {
  /** Whether rooms are configured here. */
  abstract readonly available: boolean;
  /** Where browsers reach the rooms (`wss://…`). */
  abstract readonly url: string | null;
  abstract open(
    roomName: string,
    metadata: { organizationId: string; meetingId: string; channelId: string },
  ): Promise<void>;
  /** Closes a room; one already gone is nothing. */
  abstract close(roomName: string): Promise<void>;
  /** A join token for one identity, for `ttlSeconds`. */
  abstract joinToken(
    roomName: string,
    identity: string,
    name: string,
    ttlSeconds: number,
  ): Promise<string>;
  /**
   * A token for a hidden participant that may only listen (the room's
   * transcriber, docs/synaxis.md, Live transcripts and rooms): it
   * subscribes, never publishes, and isn't shown to the room.
   */
  abstract listenToken(
    roomName: string,
    identity: string,
    ttlSeconds: number,
  ): Promise<string>;
  /**
   * Whether rooms can be recorded here: the provider's egress writes them
   * into the staging storage Synaxis reads them from (docs/synaxis.md,
   * Live transcripts and rooms).
   */
  abstract readonly recordable: boolean;
  /**
   * Starts recording a room into the staging storage at `key`: the room
   * mixed into one file, `audioOnly` or with its video. Returns the
   * recording's ID at the provider; it ends when the room closes.
   */
  abstract startRecording(
    roomName: string,
    options: { audioOnly: boolean; key: string },
  ): Promise<string>;
  /** Where a recording is: still going, written, or failed. */
  abstract recordingState(egressId: string): Promise<RoomRecordingState>;
  /**
   * A webhook's presence change or ended recording, or null for any other
   * event; throws `RoomWebhookRefusedError` when it isn't signed by the
   * provider.
   */
  abstract webhook(
    body: string,
    authorization: string | undefined,
  ): Promise<RoomWebhookEvent | null>;
}

/** The room's name on the provider for a channel. */
export const roomNameOf = (channelId: string) => `synaxis-${channelId}`;

/** LiveKit (platform-run): its server API, access tokens and webhooks. */
export class LiveKitRooms extends RoomProvider {
  readonly available = true;
  private readonly logger = new Logger(LiveKitRooms.name);
  private readonly rooms: RoomServiceClient;
  private readonly egress: EgressClient;
  private readonly receiver: WebhookReceiver;

  constructor(
    readonly url: string,
    private readonly apiKey: string,
    private readonly apiSecret: string,
    /** Whether LiveKit's egress and its storage are set up. */
    readonly recordable = false,
  ) {
    super();
    // The server API is LiveKit's same address over HTTP.
    const host = url.replace(/^ws(s?):/, 'http$1:');
    this.rooms = new RoomServiceClient(host, apiKey, apiSecret);
    this.egress = new EgressClient(host, apiKey, apiSecret);
    this.receiver = new WebhookReceiver(apiKey, apiSecret);
  }

  async open(
    roomName: string,
    metadata: { organizationId: string; meetingId: string; channelId: string },
  ): Promise<void> {
    await this.rooms.createRoom({
      name: roomName,
      // Closed by Synaxis when the meeting ends; by LiveKit when nobody
      // has been in it for an hour.
      emptyTimeout: 3600,
      departureTimeout: 3600,
      maxParticipants: 200,
      metadata: JSON.stringify(metadata),
    });
  }

  async close(roomName: string): Promise<void> {
    try {
      await this.rooms.deleteRoom(roomName);
    } catch (error) {
      // Gone already, or LiveKit closes it once it's empty.
      this.logger.warn(`Closing room ${roomName}: ${(error as Error).message}`);
    }
  }

  async joinToken(
    roomName: string,
    identity: string,
    name: string,
    ttlSeconds: number,
  ): Promise<string> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity,
      name,
      ttl: ttlSeconds,
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    return token.toJwt();
  }

  async listenToken(
    roomName: string,
    identity: string,
    ttlSeconds: number,
  ): Promise<string> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity,
      ttl: ttlSeconds,
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: false,
      canPublishData: false,
      canSubscribe: true,
      hidden: true,
    });
    return token.toJwt();
  }

  async startRecording(
    roomName: string,
    options: { audioOnly: boolean; key: string },
  ): Promise<string> {
    // Egress's own storage (its configuration) is the staging bucket: no
    // credentials travel with the request.
    const info = await this.egress.startRoomCompositeEgress(
      roomName,
      new EncodedFileOutput({
        fileType: options.audioOnly ? EncodedFileType.OGG : EncodedFileType.MP4,
        filepath: options.key,
      }),
      { audioOnly: options.audioOnly, layout: 'grid' },
    );
    return info.egressId;
  }

  async recordingState(egressId: string): Promise<RoomRecordingState> {
    const [info] = await this.egress.listEgress({ egressId });
    if (!info) return { status: 'failed', error: 'Unknown at LiveKit' };
    switch (info.status) {
      case EgressStatus.EGRESS_STARTING:
      case EgressStatus.EGRESS_ACTIVE:
      case EgressStatus.EGRESS_ENDING:
        return { status: 'active' };
      case EgressStatus.EGRESS_COMPLETE:
        return { status: 'complete' };
      default:
        return {
          status: 'failed',
          // Egress starts once someone publishes; a room nobody spoke or
          // shared in is aborted with this.
          error: /start signal not received/i.test(info.error)
            ? 'Nobody spoke or shared anything in the room'
            : info.error || EgressStatus[info.status] || 'failed',
        };
    }
  }

  async webhook(
    body: string,
    authorization: string | undefined,
  ): Promise<RoomWebhookEvent | null> {
    let event: Awaited<ReturnType<WebhookReceiver['receive']>>;
    try {
      event = await this.receiver.receive(body, authorization);
    } catch (error) {
      throw new RoomWebhookRefusedError((error as Error).message);
    }
    if (event.event === 'egress_ended' && event.egressInfo?.egressId) {
      return { kind: 'recording_ended', egressId: event.egressInfo.egressId };
    }
    if (
      (event.event !== 'participant_joined' &&
        event.event !== 'participant_left') ||
      !event.room?.name ||
      !event.participant?.identity
    ) {
      return null;
    }
    return {
      kind: 'presence',
      eventId: event.id,
      action: event.event === 'participant_joined' ? 'joined' : 'left',
      roomName: event.room.name,
      identity: event.participant.identity,
      name: event.participant.name || event.participant.identity,
      at: new Date(Number(event.createdAt) * 1000 || Date.now()),
    };
  }
}

/** No rooms here: an `aether_room` channel is refused. */
export class UnconfiguredRooms extends RoomProvider {
  readonly available = false;
  readonly recordable = false;
  readonly url = null;
  open(): Promise<void> {
    return Promise.reject(new Error('Rooms are not configured'));
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
  joinToken(): Promise<string> {
    return Promise.reject(new Error('Rooms are not configured'));
  }
  listenToken(): Promise<string> {
    return Promise.reject(new Error('Rooms are not configured'));
  }
  startRecording(): Promise<string> {
    return Promise.reject(new Error('Rooms are not configured'));
  }
  recordingState(): Promise<RoomRecordingState> {
    return Promise.reject(new Error('Rooms are not configured'));
  }
  webhook(): Promise<RoomWebhookEvent | null> {
    return Promise.reject(
      new RoomWebhookRefusedError('Rooms are not configured'),
    );
  }
}
