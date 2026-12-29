import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  isUniqueViolation,
  ProxenosEvents,
  Transactional,
  type ApiTypes,
} from '@proxenos/core';

import { MeetingBotEntity } from './meeting-bot.entity.js';
import { MeetingProviderRefusedError } from './meeting-bots.errors.js';
import {
  RecallApi,
  RecallRefusedError,
  RecallUnavailableError,
  STATUS_RANK,
  statusOfCode,
  type RecallBot,
  type RecallMediaLink,
  type RecallStatus,
} from './recall-api.js';
import { RecallConnectionsService } from './recall-connections.service.js';

const unavailable = (error: RecallUnavailableError) =>
  new ServiceUnavailableException(
    `Recall.ai can't be reached right now (${error.message}). Try again in a moment.`,
  );

/**
 * The Recall.ai bots Synaxis sends (`../../docs/synaxis.md`, Providers):
 * Proxenos is a credentialed pass-through. A bot is created once per
 * Synaxis bot ID (Recall's own idempotency key too), its status is kept as
 * Recall last reported it (webhooks, or reading the bot), and every change
 * is a `meeting-bot.status-changed`, `done` also `meeting-bot.media-ready`.
 * Media links are read from Recall when asked, never stored.
 */
@Injectable()
export class MeetingBotsService {
  private readonly logger = new Logger(MeetingBotsService.name);

  constructor(
    @InjectRepository(MeetingBotEntity)
    private readonly bots: Repository<MeetingBotEntity>,
    private readonly connections: RecallConnectionsService,
    private readonly recall: RecallApi,
    private readonly events: ProxenosEvents,
    private readonly access: AccessControl,
  ) {}

  /** Sends a bot, or answers the one already sent for this `botId`. */
  async create(
    organizationId: string,
    body: ApiTypes.MeetingBotRequest,
  ): Promise<{ created: boolean; bot: ApiTypes.MeetingBot }> {
    const existing = await this.bots.findOneBy({ botId: body.botId });
    if (existing) {
      if (existing.organizationId !== organizationId) {
        throw new NotFoundException(`Meeting bot ${body.botId} not found`);
      }
      return { created: false, bot: this.toResponse(existing) };
    }
    const { account } = await this.connections.connected(organizationId);
    let made: RecallBot;
    try {
      made = await this.recall.createBot(account, {
        meetingUrl: body.meetingUrl,
        botName: body.botName,
        joinAt: body.joinAt ? new Date(body.joinAt) : null,
        recordVideo: body.capabilities.includes('record_video'),
        recordAudio: body.capabilities.includes('record_audio'),
        transcribe: body.capabilities.includes('transcribe'),
        realtimeTranscriptUrl:
          body.capabilities.includes('transcribe') &&
          body.realtimeTranscriptUrl?.startsWith('https://')
            ? body.realtimeTranscriptUrl
            : null,
        metadata: {
          organization_id: organizationId,
          meeting_id: body.meetingId,
          bot_id: body.botId,
        },
        idempotencyKey: body.botId,
      });
    } catch (error) {
      if (error instanceof RecallUnavailableError) throw unavailable(error);
      if (error instanceof RecallRefusedError) {
        throw new MeetingProviderRefusedError(error.message);
      }
      throw error;
    }
    const now = new Date();
    const entity = this.bots.create({
      id: uuidv7(),
      organizationId,
      botId: body.botId,
      meetingId: body.meetingId,
      provider: 'recall',
      providerBotId: made.id,
      status: 'requested',
      code: null,
      subCode: null,
      statusAt: now,
      createdBy: this.access.principal().sub,
      createdAt: now,
      version: 1,
    });
    try {
      await this.bots.insert(entity);
    } catch (error) {
      // A concurrent request for the same bot won: Recall's idempotency
      // key made it the same bot.
      if (!isUniqueViolation(error)) throw error;
      const won = await this.bots.findOneByOrFail({ botId: body.botId });
      return { created: false, bot: this.toResponse(won) };
    }
    if (made.status) await this.applyStatus(made.id, made.status);
    return {
      created: true,
      bot: this.toResponse(await this.bots.findOneByOrFail({ id: entity.id })),
    };
  }

  /** The bot, its status read from Recall now (applied if it moved on). */
  async find(
    organizationId: string,
    botId: string,
  ): Promise<ApiTypes.MeetingBot> {
    const entity = await this.require(organizationId, botId);
    const { account } = await this.connections.connected(organizationId);
    let bot: RecallBot | null;
    try {
      bot = await this.recall.getBot(account, entity.providerBotId);
    } catch (error) {
      if (error instanceof RecallUnavailableError) throw unavailable(error);
      throw error;
    }
    if (bot?.status) await this.applyStatus(entity.providerBotId, bot.status);
    return this.toResponse(await this.bots.findOneByOrFail({ id: entity.id }));
  }

  async leave(organizationId: string, botId: string): Promise<void> {
    const entity = await this.require(organizationId, botId);
    const { account } = await this.connections.connected(organizationId);
    try {
      await this.recall.leaveCall(account, entity.providerBotId);
    } catch (error) {
      if (error instanceof RecallUnavailableError) throw unavailable(error);
      throw error;
    }
  }

  async media(
    organizationId: string,
    botId: string,
  ): Promise<ApiTypes.MeetingBotMedia> {
    const entity = await this.require(organizationId, botId);
    const { account } = await this.connections.connected(organizationId);
    let bot: RecallBot | null;
    try {
      bot = await this.recall.getBot(account, entity.providerBotId);
    } catch (error) {
      if (error instanceof RecallUnavailableError) throw unavailable(error);
      throw error;
    }
    const link = (value: RecallMediaLink | null | undefined) =>
      value
        ? {
            url: value.url,
            format: value.format,
            expiresAt: value.expiresAt?.toISOString() ?? null,
          }
        : null;
    return {
      video: link(bot?.media.video),
      audio: link(bot?.media.audio),
      transcript: link(bot?.media.transcript),
      participantEvents: link(bot?.media.participantEvents),
    };
  }

  async deleteMedia(organizationId: string, botId: string): Promise<void> {
    const entity = await this.require(organizationId, botId);
    const { account } = await this.connections.connected(organizationId);
    try {
      await this.recall.deleteMedia(account, entity.providerBotId);
    } catch (error) {
      if (error instanceof RecallUnavailableError) throw unavailable(error);
      throw error;
    }
  }

  /**
   * Applies a status Recall reported for one of its bots, if it moves the
   * bot on (a late `joining` after `in_call` changes nothing), publishing
   * it; `done` also publishes `meeting-bot.media-ready`. A bot Proxenos
   * didn't send is ignored. Whether it applied.
   */
  @Transactional()
  async applyStatus(
    providerBotId: string,
    reported: RecallStatus,
    organizationId?: string,
  ): Promise<boolean> {
    const status = statusOfCode(reported.code);
    if (!status) return false;
    const entity = await this.bots.findOne({
      where: { provider: 'recall', providerBotId },
      lock: { mode: 'pessimistic_write' },
    });
    if (
      !entity ||
      (organizationId && entity.organizationId !== organizationId)
    ) {
      this.logger.debug(`Ignoring Recall's status for bot ${providerBotId}`);
      return false;
    }
    if (STATUS_RANK[status] <= STATUS_RANK[entity.status]) return false;
    entity.status = status;
    entity.code = reported.code;
    entity.subCode = reported.subCode;
    entity.statusAt = reported.at;
    entity.version += 1;
    await this.bots.save(entity);
    const common = {
      botId: entity.botId,
      meetingId: entity.meetingId,
      provider: 'recall' as const,
      providerBotId: entity.providerBotId,
    };
    await this.events.emit({
      eventType: 'meeting-bot.status-changed',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        ...common,
        status,
        code: entity.code,
        subCode: entity.subCode,
        at: entity.statusAt.toISOString(),
      },
    });
    if (status === 'done') {
      await this.events.emit({
        eventType: 'meeting-bot.media-ready',
        aggregateId: entity.id,
        aggregateVersion: entity.version,
        organizationId: entity.organizationId,
        payload: common,
      });
    }
    return true;
  }

  private async require(
    organizationId: string,
    botId: string,
  ): Promise<MeetingBotEntity> {
    const entity = await this.bots.findOneBy({ botId, organizationId });
    if (!entity) throw new NotFoundException(`Meeting bot ${botId} not found`);
    return entity;
  }

  private toResponse(entity: MeetingBotEntity): ApiTypes.MeetingBot {
    return {
      botId: entity.botId,
      meetingId: entity.meetingId,
      provider: 'recall',
      providerBotId: entity.providerBotId,
      status: entity.status,
      code: entity.code,
      subCode: entity.subCode,
      updatedAt: entity.statusAt.toISOString(),
    };
  }
}
