import { Injectable, ServiceUnavailableException } from '@nestjs/common';

import type { ApiTypes } from '@synaxis/core';

import { MeetingAccess } from './meeting-access.service.js';
import { RoomProvider } from './meeting-rooms.js';
import {
  MeetingChannelInvalidError,
  MeetingNotParticipantError,
} from './meeting.errors.js';
import { MeetingsService } from './meetings.service.js';

/** How long a join token lets someone in (they're asked again after). */
const JOIN_TTL_SECONDS = 3600;

/** The identity a participant has in a room: the room names them for certain. */
export const roomIdentityOf = (participantId: string) =>
  `participant:${participantId}`;

/** The identity of a room's transcriber (a hidden participant that only listens). */
export const transcriberIdentityOf = (transcriptionId: string) =>
  `transcriber:${transcriptionId}`;

/** Whether a room identity is a transcriber's, never one of the meeting's people. */
export const isTranscriberIdentity = (identity: string) =>
  identity.startsWith('transcriber:');

/** The participant a room identity names, or null for anyone else's. */
export function participantOfIdentity(identity: string): string | null {
  const match = /^participant:([0-9a-f-]{36})$/i.exec(identity);
  return match ? match[1].toLowerCase() : null;
}

/** Joining a meeting's room (docs/synaxis.md, Live transcripts and rooms). */
@Injectable()
export class MeetingRoomsService {
  constructor(
    private readonly meetings: MeetingsService,
    private readonly access: MeetingAccess,
    private readonly rooms: RoomProvider,
  ) {}

  /**
   * A join token for the caller's participant: a person taking part,
   * signed in as themselves, in a live room of the meeting.
   */
  async join(
    organizationId: string,
    meetingId: string,
    channelId: string,
  ): Promise<ApiTypes.RoomJoin> {
    const meeting = await this.meetings.readable(organizationId, meetingId);
    const channel = meeting.channels.find((c) => c.id === channelId);
    if (!channel || channel.medium !== 'aether_room') {
      throw new MeetingChannelInvalidError('That is not one of its rooms.');
    }
    if (channel.status !== 'live' || !channel.roomName) {
      throw new MeetingChannelInvalidError(
        'The room is open only while the meeting is.',
      );
    }
    const subject = this.access.subject();
    const participant = this.access.isPerson()
      ? meeting.participants.find(
          (p) =>
            p.kind === 'person' &&
            p.status !== 'removed' &&
            p.subject === subject,
        )
      : undefined;
    if (!participant) throw new MeetingNotParticipantError();
    if (!this.rooms.url) {
      throw new ServiceUnavailableException("Rooms aren't available here.");
    }
    const identity = roomIdentityOf(participant.id);
    const token = await this.rooms.joinToken(
      channel.roomName,
      identity,
      participant.displayName,
      JOIN_TTL_SECONDS,
    );
    return {
      url: this.rooms.url,
      token,
      identity,
      roomName: channel.roomName,
      expiresAt: new Date(Date.now() + JOIN_TTL_SECONDS * 1000).toISOString(),
    };
  }
}
