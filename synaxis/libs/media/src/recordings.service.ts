import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  isUniqueViolation,
  SynaxisEvents,
  Transactional,
  type ApiTypes,
} from '@synaxis/core';
import {
  MeetingChannelEntity,
  MeetingsService,
  RecordingEntity,
  RecordingNotAvailableError,
  type BotEntity,
  MeetingEntity,
} from '@synaxis/meetings';

import { MediaFiles } from './media-files.js';
import { MediaMapper } from './media.mapper.js';

export interface KeptMedia {
  medium: 'audio' | 'video';
  format: string;
  fileId: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  failure: string | null;
}

/** The provider of rooms' recordings (LiveKit's egress). */
export const ROOM_PROVIDER = 'livekit';

/**
 * A meeting's recordings (docs/synaxis.md, Recordings): kept once per bot
 * and medium as the organization's files in Loculus, downloaded through a
 * fresh signed link, deleted (the row stays, `deleted`).
 */
@Injectable()
export class RecordingsService {
  constructor(
    @InjectRepository(RecordingEntity)
    private readonly recordings: Repository<RecordingEntity>,
    private readonly meetings: MeetingsService,
    private readonly files: MediaFiles,
    private readonly events: SynaxisEvents,
    private readonly mapper: MediaMapper,
  ) {}

  async list(
    organizationId: string,
    meetingId: string,
  ): Promise<ApiTypes.RecordingList> {
    await this.meetings.readable(organizationId, meetingId);
    const rows = await this.recordings.find({
      where: { meetingId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return { items: rows.map((row) => this.mapper.recording(row)) };
  }

  async download(
    organizationId: string,
    meetingId: string,
    recordingId: string,
  ): Promise<ApiTypes.DownloadLink> {
    await this.meetings.readable(organizationId, meetingId);
    const recording = await this.find(meetingId, recordingId);
    if (recording.status !== 'available' || !recording.fileId) {
      throw new RecordingNotAvailableError(recording.id);
    }
    return this.files.download(organizationId, recording.fileId);
  }

  async delete(
    organizationId: string,
    meetingId: string,
    recordingId: string,
  ): Promise<ApiTypes.Recording> {
    const meeting = await this.meetings.readable(
      organizationId,
      meetingId,
      'write',
    );
    const recording = await this.find(meetingId, recordingId);
    if (recording.status === 'deleted') return this.mapper.recording(recording);
    if (recording.fileId) {
      await this.files.remove(organizationId, recording.fileId);
    }
    return this.markDeleted(recording.id, meeting);
  }

  @Transactional()
  private async markDeleted(
    recordingId: string,
    meeting: MeetingEntity,
  ): Promise<ApiTypes.Recording> {
    const recording = await this.recordings.findOneOrFail({
      where: { id: recordingId },
      lock: { mode: 'pessimistic_write' },
    });
    recording.status = 'deleted';
    recording.fileId = null;
    recording.version += 1;
    await this.recordings.save(recording);
    await this.announce(recording, meeting, 'recording.deleted');
    return this.mapper.recording(recording);
  }

  /** What a bot already has kept, per medium. */
  async ofBot(botId: string): Promise<RecordingEntity[]> {
    return this.recordings.findBy({ botId });
  }

  /** Keeps (or records the failure of) a bot's recording of one medium. */
  @Transactional()
  async keep(
    bot: BotEntity,
    meeting: MeetingEntity,
    media: KeptMedia,
  ): Promise<void> {
    const existing = await this.recordings.findOne({
      where: { botId: bot.id, medium: media.medium },
      lock: { mode: 'pessimistic_write' },
    });
    if (existing?.status === 'available' || existing?.status === 'deleted') {
      return;
    }
    const recording =
      existing ??
      this.recordings.create({
        id: uuidv7(),
        organizationId: bot.organizationId,
        meetingId: bot.meetingId,
        channelId: bot.channelId,
        botId: bot.id,
        medium: media.medium,
        provider: bot.provider ?? 'recall',
        createdAt: new Date(),
        version: 0,
      });
    Object.assign(recording, {
      format: media.format,
      status: media.failure ? 'failed' : 'available',
      failure: media.failure,
      fileId: media.fileId,
      sizeBytes: media.sizeBytes,
      sha256: media.sha256,
      version: recording.version + 1,
    });
    try {
      await this.recordings.save(recording);
    } catch (error) {
      if (isUniqueViolation(error)) return;
      throw error;
    }
    if (!media.failure) {
      await this.announce(recording, meeting, 'recording.available');
    } else {
      await this.meetings.recordChange(meeting.id);
    }
  }

  /**
   * Rooms' recordings (provider `livekit`): one per live `aether_room`
   * channel whose meeting keeps audio or video, made here `processing` and
   * due at once, for the `RoomRecorder` to start. Returns how many.
   */
  @Transactional()
  async enrollRooms(now: Date): Promise<number> {
    const due: {
      channel_id: string;
      meeting_id: string;
      organization_id: string;
      retention: string;
    }[] = await this.recordings.manager
      .createQueryBuilder(MeetingChannelEntity, 'c')
      .innerJoin(MeetingEntity, 'm', 'm.id = c.meeting_id')
      .leftJoin(
        RecordingEntity,
        'r',
        'r.channel_id = c.id AND r.egress_key IS NOT NULL',
      )
      .select([
        'c.id AS channel_id',
        'm.id AS meeting_id',
        'm.organization_id AS organization_id',
        'm.retention AS retention',
      ])
      .where('c.medium = :medium', { medium: 'aether_room' })
      .andWhere('c.status = :status', { status: 'live' })
      .andWhere('c.room_name IS NOT NULL')
      .andWhere('m.retention IN (:...kept)', { kept: ['audio', 'video'] })
      .andWhere('r.id IS NULL')
      .limit(50)
      .getRawMany();
    let made = 0;
    for (const row of due) {
      const id = uuidv7();
      const medium = row.retention === 'video' ? 'video' : 'audio';
      const format = medium === 'video' ? 'mp4' : 'ogg';
      const result = await this.recordings
        .createQueryBuilder()
        .insert()
        .values({
          id,
          organizationId: row.organization_id,
          meetingId: row.meeting_id,
          channelId: row.channel_id,
          botId: null,
          medium,
          format,
          provider: ROOM_PROVIDER,
          status: 'processing',
          egressKey: `rooms/${row.organization_id}/${row.meeting_id}/${id}.${format}`,
          collectAfter: now,
          collectAttempts: 0,
          createdAt: now,
          version: 1,
        })
        .orIgnore()
        .execute();
      if ((result.raw as unknown[]).length > 0) {
        made += 1;
        await this.meetings.recordChange(row.meeting_id);
      }
    }
    return made;
  }

  /** Rooms' recordings due, each leased to this instance for `leaseMs`. */
  @Transactional()
  async claimRooms(now: Date, leaseMs: number): Promise<RecordingEntity[]> {
    const due = await this.recordings
      .createQueryBuilder('r')
      .where('r.egress_key IS NOT NULL')
      .andWhere('r.status = :status', { status: 'processing' })
      .andWhere('r.collect_after <= :now', { now })
      .orderBy('r.collect_after', 'ASC')
      .limit(10)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getMany();
    for (const recording of due) {
      recording.collectAfter = new Date(now.getTime() + leaseMs);
      await this.recordings.save(recording);
    }
    return due;
  }

  /** A room's recording's progress: its egress, its next look, its tries. */
  async updateRoom(
    id: string,
    patch: Partial<
      Pick<RecordingEntity, 'egressId' | 'collectAfter' | 'collectAttempts'>
    >,
  ): Promise<void> {
    await this.recordings.update({ id }, patch);
  }

  /** LiveKit says a recording ended: look at it now. */
  async nudgeRoom(egressId: string, now = new Date()): Promise<void> {
    await this.recordings.update(
      { egressId, status: 'processing' },
      { collectAfter: now },
    );
  }

  /** A room's recording kept in Loculus, or given up. */
  @Transactional()
  async finishRoom(
    id: string,
    media:
      | { fileId: string; sizeBytes: number; sha256: string }
      | { failure: string },
  ): Promise<void> {
    const recording = await this.recordings.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!recording || recording.status !== 'processing') return;
    const meeting = await this.meetings.load(recording.meetingId);
    if (!meeting) return;
    const kept = !('failure' in media);
    Object.assign(recording, {
      collectAfter: null,
      version: recording.version + 1,
      ...('failure' in media
        ? { status: 'failed', failure: media.failure.slice(0, 500) }
        : { status: 'available', failure: null, ...media }),
    });
    await this.recordings.save(recording);
    if (kept) {
      await this.announce(recording, meeting, 'recording.available');
    } else {
      await this.meetings.recordChange(meeting.id);
    }
  }

  /** The staging objects of a tenant's rooms' recordings not collected yet, for its purge. */
  async stagedOf(where: { organizationId: string; meetingIds?: string[] }) {
    const rows = await this.recordings.find({
      where: { organizationId: where.organizationId, status: 'processing' },
      select: { egressKey: true, meetingId: true },
    });
    return rows
      .filter(
        (r) =>
          r.egressKey &&
          (!where.meetingIds || where.meetingIds.includes(r.meetingId)),
      )
      .map((r) => r.egressKey as string);
  }

  /** The files of a tenant's recordings, for its purge. */
  async filesOf(where: { organizationId: string; meetingIds?: string[] }) {
    const rows = await this.recordings.find({
      where: { organizationId: where.organizationId },
      select: { fileId: true, meetingId: true },
    });
    return rows
      .filter(
        (r) =>
          r.fileId &&
          (!where.meetingIds || where.meetingIds.includes(r.meetingId)),
      )
      .map((r) => r.fileId as string);
  }

  private async find(meetingId: string, recordingId: string) {
    const recording = await this.recordings.findOneBy({
      id: recordingId,
      meetingId,
    });
    if (!recording) {
      throw new NotFoundException(`Recording ${recordingId} not found`);
    }
    return recording;
  }

  private async announce(
    recording: RecordingEntity,
    meeting: MeetingEntity,
    eventType: 'recording.available' | 'recording.deleted',
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: recording.id,
      aggregateVersion: recording.version,
      organizationId: recording.organizationId,
      projectId: meeting.projectId,
      payload: {
        meetingId: recording.meetingId,
        recordingId: recording.id,
        channelId: recording.channelId,
        botId: recording.botId,
        medium: recording.medium,
        status: recording.status,
        fileId: recording.fileId,
        sizeBytes: recording.sizeBytes,
      },
    });
    await this.meetings.recordChange(meeting.id);
  }
}
