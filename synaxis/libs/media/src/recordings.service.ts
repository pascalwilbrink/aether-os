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
  MeetingsService,
  RecordingEntity,
  RecordingNotAvailableError,
  type BotEntity,
  type MeetingEntity,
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
