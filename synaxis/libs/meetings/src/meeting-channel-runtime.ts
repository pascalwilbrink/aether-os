import { Injectable } from '@nestjs/common';

import { MeetingConversations } from './meeting-conversations.js';
import { RoomProvider } from './meeting-rooms.js';

/**
 * What a meeting's channels run on: Hephaestus's sessions for `aether_text`
 * channels, the room provider for `aether_room` ones.
 */
@Injectable()
export class MeetingChannelRuntime {
  constructor(
    readonly conversations: MeetingConversations,
    readonly rooms: RoomProvider,
  ) {}
}
