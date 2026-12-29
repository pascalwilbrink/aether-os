import {
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  runWithLogContext,
  Transactional,
  type ApiTypes,
  type Env,
} from '@synaxis/core';
import {
  MeetingChannelEntity,
  MeetingsService,
  participantOfIdentity,
  RoomProvider,
  RoomTranscriber,
  transcriberIdentityOf,
} from '@synaxis/meetings';

import { LiveTranscriptsService } from './live-transcripts.service.js';
import type { LiveItem } from './recall-realtime.js';

/** A room's transcripts' provider: Echo. */
export const ROOM_TRANSCRIPT_PROVIDER = 'echo';
/**
 * How long a transcription goes on without a word from Echo before
 * Synaxis asks again (Echo sends a heartbeat in silence, every 15 s).
 */
export const TRANSCRIPTION_LEASE_MS = 60_000;
/** The transcriber's join token lasts as long as any meeting. */
const LISTEN_TOKEN_TTL_S = 12 * 3600;
const MAX_RETRY_MS = 5 * 60_000;
const BATCH = 10;

/**
 * Rooms transcribed by Echo (../../../../docs/synaxis.md, Live transcripts
 * and rooms): each live room of a meeting is given to Echo with a hidden
 * participant's token that only listens, and Echo's batches
 * (`postRoomLiveSegments`) become the room's live transcript, on the
 * meeting's stream. Synaxis holds a lease on the transcription, renewed by
 * each batch: when it lapses (Echo restarted, or never answered) Synaxis
 * asks again for a new transcription, so the old one's late batches are
 * refused. Once the room closes Echo is told to stop, and
 * `ConversationCollector` turns the live segments into the final
 * transcript. `tick()` runs one round (tests).
 */
@Injectable()
export class RoomTranscription
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RoomTranscription.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    @InjectRepository(MeetingChannelEntity)
    private readonly channels: Repository<MeetingChannelEntity>,
    private readonly meetings: MeetingsService,
    private readonly rooms: RoomProvider,
    private readonly transcriber: RoomTranscriber,
    private readonly live: LiveTranscriptsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Whether rooms are transcribed here. */
  get enabled(): boolean {
    return this.rooms.available && this.transcriber.available;
  }

  onApplicationBootstrap(): void {
    const interval = this.config.get('BOT_DISPATCH_POLL_MS', { infer: true });
    if (interval > 0 && this.enabled) {
      this.timer = setInterval(() => void this.beat(), interval);
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async beat(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await runWithLogContext({}, () => this.tick());
    } catch (error) {
      this.logger.error(
        `Transcribing rooms failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (!this.enabled) return;
    for (const channel of await this.claim(now)) {
      await this.step(channel, now).catch((error: unknown) =>
        this.logger.warn(
          `Room ${channel.id}'s transcription: ${(error as Error).message}`,
        ),
      );
    }
  }

  /**
   * Echo's batch for a room: kept when it's the channel's current
   * transcription, the lease renewed while the room is live.
   */
  @Transactional()
  async receive(
    organizationId: string,
    meetingId: string,
    channelId: string,
    batch: ApiTypes.RoomSegmentBatch,
  ): Promise<ApiTypes.RoomSegmentBatchResult> {
    const channel = await this.channels.findOne({
      where: { id: channelId, meetingId },
      lock: { mode: 'pessimistic_write' },
    });
    const meeting = channel ? await this.meetings.load(meetingId) : null;
    if (
      !channel ||
      !meeting ||
      meeting.organizationId !== organizationId ||
      channel.medium !== 'aether_room'
    ) {
      throw new NotFoundException(`Channel ${channelId} not found`);
    }
    if (
      channel.transcriptionId !== batch.transcriptionId ||
      channel.collectedAt
    ) {
      return { active: false, kept: 0, leaseExpiresAt: null };
    }
    const active = channel.status === 'live';
    let lease: Date | null = null;
    if (active) {
      lease = new Date(Date.now() + TRANSCRIPTION_LEASE_MS);
      channel.transcribeAfter = lease;
      channel.transcribeAttempts = 0;
      await this.channels.save(channel);
    }
    const items: LiveItem[] = batch.segments.map((segment, i) => {
      const named = participantOfIdentity(segment.identity);
      const participant = meeting.participants.find((p) => p.id === named);
      return {
        sourceKey: `echo:${batch.transcriptionId}:${batch.batch}:${i}`,
        speaker: {
          speakerKey: segment.identity,
          label: (
            participant?.displayName ??
            segment.name ??
            segment.identity
          ).slice(0, 200),
          email: null,
          // The identity Synaxis issued names the participant for certain.
          participantId: participant?.id ?? null,
        },
        segment: {
          speakerKey: segment.identity,
          startMs: segment.startMs,
          endMs: Math.max(segment.startMs, segment.endMs),
          text: segment.text,
        },
      };
    });
    const kept = await this.live.append(
      {
        botId: null,
        organizationId,
        meetingId,
        channelId,
        provider: ROOM_TRANSCRIPT_PROVIDER,
      },
      meeting,
      { items, language: batch.language ?? null },
    );
    return { active, kept, leaseExpiresAt: lease?.toISOString() ?? null };
  }

  /**
   * Rooms due: live ones not given to Echo yet or whose lease lapsed, and
   * closed ones whose transcription is to be stopped; each leased.
   */
  @Transactional()
  private async claim(now: Date): Promise<MeetingChannelEntity[]> {
    const due = await this.channels
      .createQueryBuilder('c')
      .where('c.medium = :medium', { medium: 'aether_room' })
      .andWhere('c.room_name IS NOT NULL')
      .andWhere('c.collected_at IS NULL')
      .andWhere(
        `((c.status = 'live' AND c.transcription_id IS NULL AND c.transcribe_after IS NULL)
          OR c.transcribe_after <= :now)`,
        { now },
      )
      .orderBy('c.transcribe_after', 'ASC', 'NULLS FIRST')
      .limit(BATCH)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getMany();
    for (const channel of due) {
      channel.transcribeAfter = new Date(
        now.getTime() + TRANSCRIPTION_LEASE_MS,
      );
      await this.channels.save(channel);
    }
    return due;
  }

  private async step(channel: MeetingChannelEntity, now: Date): Promise<void> {
    const previous = channel.transcriptionId;
    if (channel.status !== 'live') {
      // The room closed: Echo stops; nothing more is due.
      if (previous) {
        await this.transcriber
          .stop(previous)
          .catch((error: unknown) =>
            this.logger.warn(
              `Stopping transcription ${previous}: ${(error as Error).message}`,
            ),
          );
      }
      await this.channels.update(channel.id, { transcribeAfter: null });
      return;
    }
    const meeting = await this.meetings.load(channel.meetingId);
    if (!meeting) return;
    if (previous) {
      // Its lease lapsed: whatever is left of it stops, and a new one starts.
      await this.transcriber.stop(previous).catch(() => undefined);
    }
    const transcriptionId = uuidv7();
    // Kept before asking: Echo's first batch may come before the answer.
    await this.channels.update(channel.id, { transcriptionId });
    try {
      const token = await this.rooms.listenToken(
        channel.roomName as string,
        transcriberIdentityOf(transcriptionId),
        LISTEN_TOKEN_TTL_S,
      );
      await this.transcriber.start({
        transcriptionId,
        organizationId: meeting.organizationId,
        meetingId: meeting.id,
        channelId: channel.id,
        room: {
          url: this.rooms.url as string,
          name: channel.roomName as string,
          token,
        },
        originAt: channel.startedAt ?? now,
        language: null,
      });
      await this.channels.update(channel.id, {
        transcribeAfter: new Date(now.getTime() + TRANSCRIPTION_LEASE_MS),
        transcribeAttempts: 0,
      });
    } catch (error) {
      const attempts = channel.transcribeAttempts + 1;
      await this.channels.update(channel.id, {
        transcribeAttempts: attempts,
        transcribeAfter: new Date(
          now.getTime() + Math.min(MAX_RETRY_MS, 10_000 * 2 ** (attempts - 1)),
        ),
      });
      throw error;
    }
  }
}
