import { Logger } from '@nestjs/common';
import {
  AccessToken,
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
   * A webhook's presence change, or null for any other event; throws
   * `RoomWebhookRefusedError` when it isn't signed by the provider.
   */
  abstract presence(
    body: string,
    authorization: string | undefined,
  ): Promise<RoomPresence | null>;
}

/** The room's name on the provider for a channel. */
export const roomNameOf = (channelId: string) => `synaxis-${channelId}`;

/** LiveKit (platform-run): its server API, access tokens and webhooks. */
export class LiveKitRooms extends RoomProvider {
  readonly available = true;
  private readonly logger = new Logger(LiveKitRooms.name);
  private readonly rooms: RoomServiceClient;
  private readonly receiver: WebhookReceiver;

  constructor(
    readonly url: string,
    private readonly apiKey: string,
    private readonly apiSecret: string,
  ) {
    super();
    // The server API is LiveKit's same address over HTTP.
    this.rooms = new RoomServiceClient(
      url.replace(/^ws(s?):/, 'http$1:'),
      apiKey,
      apiSecret,
    );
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

  async presence(
    body: string,
    authorization: string | undefined,
  ): Promise<RoomPresence | null> {
    let event: Awaited<ReturnType<WebhookReceiver['receive']>>;
    try {
      event = await this.receiver.receive(body, authorization);
    } catch (error) {
      throw new RoomWebhookRefusedError((error as Error).message);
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
  presence(): Promise<RoomPresence | null> {
    return Promise.reject(
      new RoomWebhookRefusedError('Rooms are not configured'),
    );
  }
}
