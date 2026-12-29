import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { Transactional } from '@synaxis/core';
import {
  MeetingChangesService,
  TranscriptEntity,
  TranscriptSegmentEntity,
  TranscriptSpeakerEntity,
  type MeetingEntity,
} from '@synaxis/meetings';

import { candidatesOf, MediaMapper } from './media.mapper.js';
import type { ParsedTranscript } from './recall-media.js';
import type { LiveDelivery } from './recall-realtime.js';
import { participantByEmail } from './speakers.js';

/**
 * Where a live transcript's words come from: a bot in a call, or (no bot)
 * a room's transcriber.
 */
export interface LiveSource {
  botId: string | null;
  organizationId: string;
  meetingId: string;
  channelId: string;
  provider: string;
}

/**
 * Live transcripts (docs/synaxis.md, Live transcripts and rooms): one per
 * bot while its call runs, or per room while Echo transcribes it, its segments kept as they arrive (a delivery
 * seen before adds nothing) and put on the meeting's stream as one
 * `segments` change per delivery, never on RabbitMQ; speakers mapped by
 * address as a final transcript's are. Deleted once the final transcript
 * is kept (`TranscriptsService.discardLive`).
 */
@Injectable()
export class LiveTranscriptsService {
  constructor(
    @InjectRepository(TranscriptEntity)
    private readonly transcripts: Repository<TranscriptEntity>,
    @InjectRepository(TranscriptSegmentEntity)
    private readonly segments: Repository<TranscriptSegmentEntity>,
    @InjectRepository(TranscriptSpeakerEntity)
    private readonly speakers: Repository<TranscriptSpeakerEntity>,
    private readonly changes: MeetingChangesService,
    private readonly mapper: MediaMapper,
  ) {}

  /** Keeps a delivery's new segments; how many were new. */
  @Transactional()
  async append(
    source: LiveSource,
    meeting: MeetingEntity,
    delivery: LiveDelivery,
  ): Promise<number> {
    if (delivery.items.length === 0) return 0;
    const transcript = await this.liveOf(source, delivery.language);
    const seen = new Set(
      (
        await this.segments.find({
          select: { sourceKey: true },
          where: {
            transcriptId: transcript.id,
            sourceKey: In(delivery.items.map((item) => item.sourceKey)),
          },
        })
      ).map((row) => row.sourceKey),
    );
    const fresh = delivery.items.filter((item) => !seen.has(item.sourceKey));
    if (fresh.length === 0) return 0;

    const known = new Map(
      (await this.speakers.findBy({ transcriptId: transcript.id })).map(
        (speaker) => [speaker.speakerKey, speaker],
      ),
    );
    const candidates = candidatesOf(meeting);
    for (const { speaker } of fresh) {
      if (!speaker) continue;
      const earlier = known.get(speaker.speakerKey);
      if (!earlier) {
        // A room's speakers are known for certain (their identity).
        const participantId =
          speaker.participantId !== undefined
            ? speaker.participantId
            : participantByEmail(speaker.email, candidates);
        const row = this.speakers.create({
          transcriptId: transcript.id,
          speakerKey: speaker.speakerKey,
          label: speaker.label,
          email: speaker.email,
          participantId,
          mappedBy: participantId ? 'identity' : null,
        });
        await this.speakers.insert(row);
        known.set(speaker.speakerKey, row);
      } else if (!earlier.email && speaker.email && !earlier.mappedBy) {
        // The call showed their address only later: map them now.
        earlier.email = speaker.email;
        earlier.participantId = participantByEmail(speaker.email, candidates);
        earlier.mappedBy = earlier.participantId ? 'identity' : null;
        await this.speakers.save(earlier);
      }
    }

    const rows = fresh.map((item, i) =>
      this.segments.create({
        transcriptId: transcript.id,
        ordinal: transcript.segmentCount + i,
        sourceKey: item.sourceKey,
        ...item.segment,
      }),
    );
    await this.segments.insert(rows);
    await this.transcripts.update(transcript.id, {
      segmentCount: transcript.segmentCount + rows.length,
      language: transcript.language ?? delivery.language,
      version: transcript.version + 1,
    });
    await this.changes.recordSegments(meeting, {
      transcriptId: transcript.id,
      channelId: transcript.channelId,
      items: rows.map((row) => this.mapper.segment(row)),
    });
    return rows.length;
  }

  /**
   * A room's live transcript joined up as its final one (its speakers as
   * mapped, its segments in order), or null when nobody was heard.
   */
  async ofRoom(channelId: string): Promise<ParsedTranscript | null> {
    const live = await this.transcripts.findOneBy({
      channelId,
      kind: 'live',
      botId: IsNull(),
    });
    if (!live) return null;
    const speakers = await this.speakers.findBy({ transcriptId: live.id });
    const segments = await this.segments.find({
      where: { transcriptId: live.id },
      order: { ordinal: 'ASC' },
    });
    return {
      language: live.language,
      speakers: speakers.map((speaker) => ({
        speakerKey: speaker.speakerKey,
        label: speaker.label,
        email: speaker.email,
        participantId: speaker.participantId,
      })),
      segments: segments.map(({ speakerKey, startMs, endMs, text }) => ({
        speakerKey,
        startMs,
        endMs,
        text,
      })),
    };
  }

  /** The bot's (or room's) live transcript, locked; made on its first words. */
  private async liveOf(
    source: LiveSource,
    language: string | null,
  ): Promise<TranscriptEntity> {
    const find = () =>
      this.transcripts.findOne({
        where: source.botId
          ? { botId: source.botId, kind: 'live' }
          : { channelId: source.channelId, kind: 'live', botId: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
    const existing = await find();
    if (existing) return existing;
    // Another delivery may make it first (`uq_transcripts_bot`,
    // `uq_transcripts_room_live`): nothing then.
    await this.transcripts
      .createQueryBuilder()
      .insert()
      .values({
        id: uuidv7(),
        organizationId: source.organizationId,
        meetingId: source.meetingId,
        channelId: source.channelId,
        botId: source.botId,
        kind: 'live',
        provider: source.provider,
        language,
        status: 'processing',
        current: false,
        segmentCount: 0,
        fileId: null,
        createdAt: new Date(),
        version: 1,
      })
      .orIgnore()
      .execute();
    return (await find())!;
  }
}
