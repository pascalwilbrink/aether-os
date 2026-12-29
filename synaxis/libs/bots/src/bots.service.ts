import { randomBytes, timingSafeEqual } from 'node:crypto';

import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  isUniqueViolation,
  OnDomainEvent,
  SynaxisEvents,
  Transactional,
  type ApiTypes,
  type DomainEvent,
  type MeetingBotMediaReady,
  type MeetingBotStatusChanged,
} from '@synaxis/core';
import {
  BotAlreadyActiveError,
  BotEntity,
  isClosed,
  MeetingAccess,
  MeetingChannelInvalidError,
  MeetingClosedError,
  MeetingLiveTranscriptUnavailableError,
  MeetingMapper,
  MeetingProviderUnavailableError,
  MeetingRetentionExceededError,
  MeetingSettingsService,
  MeetingsService,
  withinRetention,
  type MeetingEntity,
} from '@synaxis/meetings';

import {
  ACTIVE_BOT_STATUSES,
  AFTER_CHECK_MS,
  defaultCapabilities,
  DISPATCH_LEAD_MS,
  DISPATCH_WINDOW_MS,
  dispatchBackoffMs,
  MEDIA_ATTEMPTS,
  mediaBackoffMs,
  moveFor,
  retentionNeeded,
  STATUS_TIMEOUT_MS,
  type BotMove,
} from './bot-transitions.js';
import {
  MeetingBotProvider,
  ProviderUnavailableError,
  type BotDispatch,
  type ProviderBotState,
} from './meeting-bot-provider.js';

/** Work the dispatcher does outside a transaction, after claiming it. */
export type BotWork =
  | {
      kind: 'dispatch';
      organizationId: string;
      botId: string;
      request: BotDispatch;
    }
  | { kind: 'check'; organizationId: string; botId: string }
  | { kind: 'leave'; organizationId: string; botId: string };

/** How long a claimed dispatch is held before another instance may retry it. */
const LEASE_MS = 2 * 60_000;

const BATCH = 20;

/**
 * Bots (docs/synaxis.md, Bots): sent into a meeting's call (`202`,
 * `requested`), dispatched by `BotDispatcher` through the provider, moved
 * by the provider's events (Proxenos's `meeting-bot.*`) only forward, timed
 * out, and called back when the meeting ends. Every change is announced
 * (`bot.*` on `synaxis.events` where the catalogue has one) and written to
 * the meeting's stream, in its transaction.
 */
@Injectable()
export class BotsService {
  private readonly logger = new Logger(BotsService.name);

  constructor(
    @InjectRepository(BotEntity)
    private readonly bots: Repository<BotEntity>,
    private readonly meetings: MeetingsService,
    private readonly settings: MeetingSettingsService,
    private readonly provider: MeetingBotProvider,
    private readonly events: SynaxisEvents,
    private readonly mapper: MeetingMapper,
    private readonly access: MeetingAccess,
  ) {}

  async list(
    organizationId: string,
    meetingId: string,
  ): Promise<ApiTypes.BotList> {
    const meeting = await this.meetings.readable(organizationId, meetingId);
    return { items: this.sorted(meeting.bots).map((b) => this.mapper.bot(b)) };
  }

  /** Sends a notes bot into one of the meeting's calls (`requested`). */
  async send(
    organizationId: string,
    meetingId: string,
    request: ApiTypes.BotRequest,
    idempotencyKey: string,
  ): Promise<ApiTypes.Bot> {
    const meeting = await this.meetings.readable(
      organizationId,
      meetingId,
      'write',
    );
    const earlier = await this.bots.findOneBy({
      organizationId,
      idempotencyKey,
    });
    if (earlier) {
      if (earlier.meetingId !== meetingId) {
        throw new NotFoundException(`Bot ${earlier.id} not found`);
      }
      return this.mapper.bot(earlier);
    }
    if (isClosed(meeting.status)) throw new MeetingClosedError(meeting.id);
    const channel = meeting.channels.find((c) => c.id === request.channelId);
    if (!channel || channel.medium !== 'external_call' || !channel.url) {
      throw new MeetingChannelInvalidError(
        "A notes bot joins one of the meeting's calls.",
      );
    }
    if (channel.status === 'ended') {
      throw new MeetingChannelInvalidError('That call has ended.');
    }
    const capabilities = [
      ...new Set(
        request.capabilities ?? defaultCapabilities(meeting.retention),
      ),
    ];
    if (capabilities.includes('live_transcript')) {
      if (!capabilities.includes('transcribe')) capabilities.push('transcribe');
      if (!this.provider.liveTranscripts) {
        throw new MeetingLiveTranscriptUnavailableError();
      }
    }
    const needed = retentionNeeded(capabilities);
    if (!withinRetention(needed, meeting.retention)) {
      throw new MeetingRetentionExceededError(needed, meeting.retention);
    }
    if (
      meeting.bots.some(
        (b) =>
          b.channelId === channel.id && ACTIVE_BOT_STATUSES.includes(b.status),
      )
    ) {
      throw new BotAlreadyActiveError(channel.id);
    }
    let connected: boolean;
    try {
      connected = await this.provider.isConnected(organizationId);
    } catch (error) {
      if (!(error instanceof ProviderUnavailableError)) throw error;
      throw new ServiceUnavailableException(
        `The meeting bots' provider can't be reached right now (${error.message}). Try again in a moment.`,
      );
    }
    if (!connected) {
      throw new MeetingProviderUnavailableError(
        'The organization has no meeting bot provider connected: an owner or admin connects Recall.ai in its meeting settings.',
      );
    }
    const { botName } = await this.settings.get(organizationId);
    return this.insert(meeting, {
      channelId: channel.id,
      capabilities,
      displayName: botName,
      idempotencyKey,
    });
  }

  @Transactional()
  private async insert(
    meeting: MeetingEntity,
    fields: Pick<
      BotEntity,
      'channelId' | 'capabilities' | 'displayName' | 'idempotencyKey'
    >,
  ): Promise<ApiTypes.Bot> {
    const now = new Date();
    const start = meeting.scheduledStart ?? now;
    const dispatchAt = new Date(
      Math.max(now.getTime(), start.getTime() - DISPATCH_LEAD_MS),
    );
    const entity = this.bots.create({
      id: uuidv7(),
      organizationId: meeting.organizationId,
      meetingId: meeting.id,
      purpose: 'notes',
      provider: null,
      providerBotId: null,
      status: 'requested',
      failure: null,
      statusSince: now,
      nextAttemptAt: dispatchAt,
      attempts: 0,
      dispatchDeadline: new Date(
        Math.max(now.getTime(), start.getTime()) + DISPATCH_WINDOW_MS,
      ),
      statusChecked: false,
      leaveRequestedAt: null,
      leaveSentAt: null,
      mediaStatus: 'none',
      nextMediaAt: null,
      mediaAttempts: 0,
      createdBy: this.access.subject(),
      createdAt: now,
      version: 1,
      liveToken: fields.capabilities.includes('live_transcript')
        ? randomBytes(24).toString('base64url')
        : null,
      ...fields,
    });
    try {
      await this.bots.insert(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const earlier = await this.bots.findOneBy({
        organizationId: meeting.organizationId,
        idempotencyKey: fields.idempotencyKey,
      });
      if (earlier) return this.mapper.bot(earlier);
      throw new BotAlreadyActiveError(fields.channelId);
    }
    await this.announce(entity, meeting, 'bot.requested');
    return this.mapper.bot(entity);
  }

  /**
   * Calls a bot back: one not dispatched yet is cancelled; one on its way
   * or in the call is told to leave (by the dispatcher), and is `left` once
   * the provider says so.
   */
  @Transactional()
  async leave(
    organizationId: string,
    meetingId: string,
    botId: string,
  ): Promise<ApiTypes.Bot> {
    const meeting = await this.meetings.readable(
      organizationId,
      meetingId,
      'write',
    );
    const bot = await this.lock(botId);
    if (!bot || bot.meetingId !== meeting.id) {
      throw new NotFoundException(`Bot ${botId} not found`);
    }
    if (bot.status === 'requested') {
      await this.move(bot, { status: 'cancelled', failure: null }, meeting);
    } else if (
      ['dispatching', 'joining', 'waiting_room', 'in_call'].includes(
        bot.status,
      ) &&
      !bot.leaveRequestedAt
    ) {
      bot.leaveRequestedAt = new Date();
      bot.nextAttemptAt = new Date();
      bot.version += 1;
      await this.bots.save(bot);
      await this.meetings.recordChange(meeting.id);
    }
    return this.mapper.bot(bot);
  }

  // ---------- the dispatcher's side ----------

  /**
   * Claims the bots due now (`FOR UPDATE SKIP LOCKED`), so instances never
   * take the same one: decides what each needs and holds it for the lease.
   * Bots of a meeting that closed are cancelled or told to leave.
   */
  @Transactional()
  async claimDue(now = new Date()): Promise<BotWork[]> {
    const due = await this.bots
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('b.status IN (:...statuses)', { statuses: ACTIVE_BOT_STATUSES })
      // Due, or in the call of a meeting that has closed: called back now.
      .andWhere(
        `(b.next_attempt_at <= :now OR (b.leave_sent_at IS NULL AND b.status <> 'requested' AND EXISTS (
          SELECT 1 FROM meetings m WHERE m.id = b.meeting_id AND m.status IN ('ended', 'cancelled'))))`,
        { now },
      )
      .orderBy('b.next_attempt_at', 'ASC', 'NULLS FIRST')
      .take(BATCH)
      .getMany();
    const work: BotWork[] = [];
    for (const bot of due) {
      const meeting = await this.meetings.load(bot.meetingId);
      if (!meeting) continue;
      const item = await this.claim(bot, meeting, now);
      if (item) work.push(item);
    }
    return work;
  }

  private async claim(
    bot: BotEntity,
    meeting: MeetingEntity,
    now: Date,
  ): Promise<BotWork | null> {
    const closed = isClosed(meeting.status);
    const base = { organizationId: bot.organizationId, botId: bot.id };
    if (bot.status === 'requested' || bot.status === 'dispatching') {
      if (closed || bot.leaveRequestedAt) {
        await this.move(bot, { status: 'cancelled', failure: null }, meeting);
        return null;
      }
      const channel = meeting.channels.find((c) => c.id === bot.channelId);
      if (!channel?.url || channel.status === 'ended') {
        await this.move(
          bot,
          {
            status: 'failed',
            failure: {
              reason: 'meeting_not_found',
              detail: 'The call is no longer part of the meeting.',
            },
          },
          meeting,
        );
        return null;
      }
      bot.status = 'dispatching';
      bot.attempts += 1;
      bot.nextAttemptAt = new Date(now.getTime() + LEASE_MS);
      await this.bots.save(bot);
      return {
        kind: 'dispatch',
        ...base,
        request: {
          botId: bot.id,
          meetingId: bot.meetingId,
          meetingUrl: channel.url,
          botName: bot.displayName,
          joinAt: meeting.scheduledStart,
          capabilities: bot.capabilities,
          liveToken: bot.liveToken,
        },
      };
    }
    // joining, waiting_room, in_call
    if (closed || bot.leaveRequestedAt) {
      bot.leaveRequestedAt ??= now;
      if (!bot.leaveSentAt) {
        bot.leaveSentAt = now;
        bot.nextAttemptAt = new Date(now.getTime() + AFTER_CHECK_MS);
        await this.bots.save(bot);
        return { kind: 'leave', ...base };
      }
      if (!bot.statusChecked) {
        bot.statusChecked = true;
        bot.nextAttemptAt = new Date(now.getTime() + AFTER_CHECK_MS);
        await this.bots.save(bot);
        return { kind: 'check', ...base };
      }
      // Told to leave, asked about, and still not gone: it left as far as
      // Synaxis knows (its media still arrives if the provider sends it).
      await this.move(bot, { status: 'left', failure: null }, meeting);
      return null;
    }
    if (bot.status === 'in_call') {
      bot.nextAttemptAt = null;
      await this.bots.save(bot);
      return null;
    }
    if (!bot.statusChecked) {
      bot.statusChecked = true;
      bot.nextAttemptAt = new Date(now.getTime() + AFTER_CHECK_MS);
      await this.bots.save(bot);
      return { kind: 'check', ...base };
    }
    await this.move(
      bot,
      {
        status: 'failed',
        failure:
          bot.status === 'waiting_room'
            ? {
                reason: 'not_admitted',
                detail: 'Nobody let it in from the waiting room.',
              }
            : {
                reason: 'timeout',
                detail: "It didn't get into the call in time.",
              },
      },
      meeting,
    );
    return null;
  }

  /**
   * The provider took the bot: it's joining. True when it was called back
   * meanwhile, so the provider must make it leave at once.
   */
  @Transactional()
  async dispatched(botId: string, providerBotId: string): Promise<boolean> {
    const bot = await this.lock(botId);
    if (!bot) return false;
    bot.provider = this.provider.id;
    bot.providerBotId = providerBotId;
    if (bot.status !== 'dispatching') {
      await this.bots.save(bot);
      return bot.leaveRequestedAt !== null && bot.leaveSentAt === null;
    }
    const meeting = await this.meetings.load(bot.meetingId);
    if (!meeting) return false;
    await this.move(bot, { status: 'joining', failure: null }, meeting);
    // Scheduled ahead: it only starts joining at the meeting's start.
    const start = meeting.scheduledStart?.getTime() ?? 0;
    if (start > Date.now() && bot.nextAttemptAt) {
      bot.nextAttemptAt = new Date(start + STATUS_TIMEOUT_MS.joining!);
      await this.bots.save(bot);
    }
    return false;
  }

  /**
   * The provider refused the bot (failed), or didn't answer (`requested`
   * again with backoff, failed once its window has passed).
   */
  @Transactional()
  async dispatchFailed(
    botId: string,
    refused: boolean,
    detail: string,
    now = new Date(),
  ): Promise<void> {
    const bot = await this.lock(botId);
    if (!bot || bot.status !== 'dispatching') return;
    const meeting = await this.meetings.load(bot.meetingId);
    if (!meeting) return;
    if (refused || now >= bot.dispatchDeadline) {
      await this.move(
        bot,
        {
          status: 'failed',
          failure: {
            reason: refused ? 'provider_refused' : 'provider_unavailable',
            detail: detail.slice(0, 500),
          },
        },
        meeting,
      );
      return;
    }
    bot.status = 'requested';
    bot.nextAttemptAt = new Date(
      now.getTime() + dispatchBackoffMs(bot.attempts),
    );
    await this.bots.save(bot);
  }

  /** The provider's status, read when its events went quiet. */
  @Transactional()
  async checked(botId: string, state: ProviderBotState | null): Promise<void> {
    if (!state) return;
    const bot = await this.lock(botId);
    if (bot) await this.apply(bot, state);
  }

  // ---------- the provider's events ----------

  @OnDomainEvent('proxenos.meeting-bot.status-changed')
  @Transactional()
  async onStatusChanged(
    event: DomainEvent<MeetingBotStatusChanged>,
  ): Promise<void> {
    const bot = await this.lock(event.payload.botId);
    if (!bot || bot.organizationId !== event.organizationId) return;
    bot.provider ??= this.provider.id;
    bot.providerBotId ??= event.payload.providerBotId;
    await this.apply(bot, {
      status: event.payload.status,
      code: event.payload.code,
      subCode: event.payload.subCode,
    });
  }

  /** What the bot recorded is ready: fetched into Loculus by `MediaCollector`. */
  @OnDomainEvent('proxenos.meeting-bot.media-ready')
  @Transactional()
  async onMediaReady(event: DomainEvent<MeetingBotMediaReady>): Promise<void> {
    const bot = await this.lock(event.payload.botId);
    if (!bot || bot.organizationId !== event.organizationId) return;
    if (bot.mediaStatus !== 'none') return;
    bot.mediaStatus = 'pending';
    bot.nextMediaAt = new Date();
    await this.bots.save(bot);
  }

  private async apply(bot: BotEntity, state: ProviderBotState): Promise<void> {
    const move = moveFor(bot.status, state);
    if (!move) return;
    const meeting = await this.meetings.load(bot.meetingId);
    if (!meeting) return;
    await this.move(bot, move, meeting);
  }

  // ---------- media ----------

  /** Claims bots whose media is due to be fetched (`FOR UPDATE SKIP LOCKED`). */
  @Transactional()
  async claimMedia(now = new Date()): Promise<BotEntity[]> {
    const due = await this.bots
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('b.media_status IN (:...statuses)', {
        statuses: ['pending', 'collecting'],
      })
      .andWhere('b.next_media_at <= :now', { now })
      .orderBy('b.next_media_at', 'ASC')
      .take(5)
      .getMany();
    for (const bot of due) {
      bot.mediaStatus = 'collecting';
      bot.mediaAttempts += 1;
      bot.nextMediaAt = new Date(now.getTime() + 30 * 60_000);
      await this.bots.save(bot);
    }
    return due;
  }

  /** Its media is kept (or failed for good, after its attempts). */
  @Transactional()
  async mediaDone(botId: string, failed: boolean, now = new Date()) {
    const bot = await this.lock(botId);
    if (!bot) return;
    if (!failed) {
      bot.mediaStatus = 'collected';
      bot.nextMediaAt = null;
    } else if (bot.mediaAttempts >= MEDIA_ATTEMPTS) {
      bot.mediaStatus = 'failed';
      bot.nextMediaAt = null;
    } else {
      bot.mediaStatus = 'pending';
      bot.nextMediaAt = new Date(
        now.getTime() + mediaBackoffMs(bot.mediaAttempts),
      );
    }
    await this.bots.save(bot);
  }

  /** A bot's meeting, whole (for the media collector). */
  /**
   * The bot a live transcript's delivery is for, when its token is the
   * bot's (compared in constant time) and its transcript is still live: on
   * its way, in the call, or just left with its media not yet kept. Null
   * otherwise, the same for an unknown bot as for a wrong token.
   */
  async liveSource(
    botId: string,
    token: string,
  ): Promise<{ bot: BotEntity; live: boolean } | null> {
    const bot = await this.bots.findOneBy({ id: botId });
    if (!bot?.liveToken) return null;
    const expected = Buffer.from(bot.liveToken);
    const given = Buffer.from(token);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return null;
    }
    const live =
      (ACTIVE_BOT_STATUSES.includes(bot.status) || bot.status === 'left') &&
      ['none', 'pending', 'collecting'].includes(bot.mediaStatus);
    return { bot, live };
  }

  meetingOf(meetingId: string): Promise<MeetingEntity | null> {
    return this.meetings.load(meetingId);
  }

  /** The meetings of a project that have bots, for its purge. */
  async meetingIdsOfProject(
    organizationId: string,
    projectId: string,
  ): Promise<string[]> {
    const rows: { id: string }[] = await this.bots.query(
      'SELECT id FROM meetings WHERE organization_id = $1 AND project_id = $2',
      [organizationId, projectId],
    );
    return rows.map((row) => row.id);
  }

  /** The bots of a tenant whose media was fetched, for deleting at the provider. */
  findAll(where: { organizationId: string }): Promise<BotEntity[]> {
    return this.bots.find({
      where: { ...where, providerBotId: Not(IsNull()) },
    });
  }

  // ---------- helpers ----------

  private async move(
    bot: BotEntity,
    move: BotMove,
    meeting: MeetingEntity,
  ): Promise<void> {
    const now = new Date();
    bot.status = move.status;
    bot.failure = move.failure;
    bot.statusSince = now;
    bot.statusChecked = false;
    const timeout = STATUS_TIMEOUT_MS[move.status];
    const active = ['joining', 'waiting_room', 'in_call'].includes(move.status);
    bot.nextAttemptAt =
      active && bot.leaveRequestedAt && !bot.leaveSentAt
        ? now
        : timeout
          ? new Date(now.getTime() + timeout)
          : null;
    bot.version += 1;
    await this.bots.save(bot);
    const eventType =
      move.status === 'in_call'
        ? 'bot.joined'
        : move.status === 'left'
          ? 'bot.left'
          : move.status === 'failed'
            ? 'bot.failed'
            : null;
    if (eventType) {
      await this.announce(bot, meeting, eventType);
    } else {
      await this.meetings.recordChange(meeting.id);
    }
  }

  private async announce(
    bot: BotEntity,
    meeting: MeetingEntity,
    eventType: 'bot.requested' | 'bot.joined' | 'bot.left' | 'bot.failed',
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: bot.id,
      aggregateVersion: bot.version,
      organizationId: bot.organizationId,
      projectId: meeting.projectId,
      payload: {
        meetingId: bot.meetingId,
        botId: bot.id,
        channelId: bot.channelId,
        organizerId: meeting.organizerId,
        status: bot.status,
        provider: bot.provider,
        failureReason: bot.failure?.reason ?? null,
        capabilities: bot.capabilities,
      },
    });
    await this.meetings.recordChange(meeting.id);
  }

  private lock(botId: string): Promise<BotEntity | null> {
    return this.bots.findOne({
      where: { id: botId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private sorted(bots: BotEntity[]): BotEntity[] {
    return [...bots].sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        b.id.localeCompare(a.id),
    );
  }
}
