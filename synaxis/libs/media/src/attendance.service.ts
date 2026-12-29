import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
  Transactional,
  type ApiTypes,
} from '@synaxis/core';
import {
  AttendanceEntity,
  MeetingChannelEntity,
  MeetingsService,
  isTranscriberIdentity,
  participantOfIdentity,
  type BotEntity,
  type MeetingEntity,
  type RoomPresence,
} from '@synaxis/meetings';

import { candidatesOf, MediaMapper } from './media.mapper.js';
import type { ParsedAttendance } from './recall-media.js';
import { participantByEmail } from './speakers.js';

/**
 * Who joined and left a meeting's calls, as its bots saw them, each matched
 * to a participant by address only (docs/synaxis.md, attendance).
 */
@Injectable()
export class AttendanceService {
  constructor(
    @InjectRepository(AttendanceEntity)
    private readonly attendance: Repository<AttendanceEntity>,
    @InjectRepository(MeetingChannelEntity)
    private readonly channels: Repository<MeetingChannelEntity>,
    private readonly meetings: MeetingsService,
    private readonly mapper: MediaMapper,
  ) {}

  async list(
    organizationId: string,
    meetingId: string,
    query: { limit: number; cursor?: string | null },
  ): Promise<ApiTypes.AttendancePage> {
    await this.meetings.readable(organizationId, meetingId);
    const binding = cursorBinding({
      sort: 'at',
      direction: 'ASC',
      filters: { organizationId, meetingId },
    });
    const builder = this.attendance
      .createQueryBuilder('a')
      .where('a.meeting_id = :meetingId', { meetingId });
    if (query.cursor) {
      const position = decodeCursor(query.cursor, binding);
      builder.andWhere('(a.at, a.id) > (:key, :id)', {
        key: position.key,
        id: position.id,
      });
    }
    const rows = await builder
      .orderBy('a.at', 'ASC')
      .addOrderBy('a.id', 'ASC')
      .take(query.limit + 1)
      .getMany();
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items: items.map((row) => this.mapper.attendance(row)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ key: last.at, id: last.id }, binding)
          : null,
    };
  }

  /** Records a bot's joins and leaves once (the media fetched again adds nothing). */
  @Transactional()
  async record(
    bot: BotEntity,
    meeting: MeetingEntity,
    entries: ParsedAttendance[],
  ): Promise<void> {
    if (entries.length === 0) return;
    if (await this.attendance.existsBy({ botId: bot.id })) return;
    const candidates = candidatesOf(meeting);
    await this.attendance.insert(
      entries.map((entry) => ({
        id: uuidv7(),
        organizationId: bot.organizationId,
        meetingId: bot.meetingId,
        channelId: bot.channelId,
        botId: bot.id,
        participantId: participantByEmail(entry.email, candidates),
        speakerKey: entry.speakerKey,
        name: entry.name,
        action: entry.action,
        at: entry.at,
      })),
    );
  }

  /**
   * Records someone joining or leaving one of the meeting's rooms, as the
   * room provider saw it: the identity Synaxis issued names the participant
   * for certain. A room Synaxis doesn't know, or a delivery seen before,
   * adds nothing.
   */
  @Transactional()
  async recordPresence(presence: RoomPresence): Promise<boolean> {
    // The room's transcriber listens; it isn't one of the meeting's people.
    if (isTranscriberIdentity(presence.identity)) return false;
    const channel = await this.channels.findOneBy({
      roomName: presence.roomName,
      medium: 'aether_room',
    });
    if (!channel) return false;
    const meeting = await this.meetings.load(channel.meetingId);
    if (!meeting) return false;
    const seen = await this.attendance.existsBy({
      channelId: channel.id,
      speakerKey: presence.identity,
      action: presence.action,
      at: presence.at,
    });
    if (seen) return false;
    const named = participantOfIdentity(presence.identity);
    const participant = meeting.participants.find((p) => p.id === named);
    await this.attendance.insert({
      id: uuidv7(),
      organizationId: meeting.organizationId,
      meetingId: meeting.id,
      channelId: channel.id,
      botId: null,
      participantId: participant?.id ?? null,
      speakerKey: presence.identity,
      name: (participant?.displayName ?? presence.name).slice(0, 200),
      action: presence.action,
      at: presence.at,
    });
    await this.meetings.recordChange(meeting.id);
    return true;
  }
}
