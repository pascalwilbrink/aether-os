import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { isUniqueViolation, Transactional } from '@proxenos/core';

import { MeetingBotsService } from './meeting-bots.service.js';
import { RecallConnectionsService } from './recall-connections.service.js';
import { RecallDeliveryEntity } from './recall-delivery.entity.js';
import { isValidSvixSignature } from './svix-signature.js';

export interface RecallDelivery {
  organizationId: string;
  id: string;
  timestamp: string;
  signature: string;
  /** Exactly the bytes Recall signed. */
  rawBody: Buffer;
}

/** The parts of a Recall bot status webhook read here. */
interface RecallWebhookBody {
  event?: unknown;
  data?: {
    data?: { code?: unknown; sub_code?: unknown; updated_at?: unknown };
    bot?: { id?: unknown };
  };
}

/**
 * Recall.ai's webhooks for an organization: verified with its webhook
 * secret (Svix's signature) before anything else, handled once per
 * delivery ID, then bot status events (`bot.*`) move the bot Synaxis sent.
 * Anything else (recording and transcript events, bots Proxenos didn't
 * send) is acknowledged and dropped: `bot.done` says the media is ready.
 */
@Injectable()
export class RecallWebhooksService {
  private readonly logger = new Logger(RecallWebhooksService.name);

  constructor(
    @InjectRepository(RecallDeliveryEntity)
    private readonly deliveries: Repository<RecallDeliveryEntity>,
    private readonly connections: RecallConnectionsService,
    private readonly bots: MeetingBotsService,
  ) {}

  async receive(delivery: RecallDelivery): Promise<void> {
    const connected = await this.connections.find(delivery.organizationId);
    if (
      !connected ||
      !isValidSvixSignature(connected.webhookSecret, {
        id: delivery.id,
        timestamp: delivery.timestamp,
        signature: delivery.signature,
        body: delivery.rawBody,
      })
    ) {
      throw new UnauthorizedException('Not a signed Recall.ai delivery');
    }
    let body: RecallWebhookBody;
    try {
      body = JSON.parse(delivery.rawBody.toString('utf8')) as RecallWebhookBody;
    } catch {
      throw new UnauthorizedException('Not a Recall.ai delivery');
    }
    await this.handle(delivery, body);
  }

  @Transactional()
  private async handle(
    delivery: RecallDelivery,
    body: RecallWebhookBody,
  ): Promise<void> {
    const event =
      typeof body.event === 'string' ? body.event.slice(0, 100) : '';
    try {
      await this.deliveries.insert({
        organizationId: delivery.organizationId,
        deliveryId: delivery.id.slice(0, 200),
        event,
        receivedAt: new Date(),
      });
    } catch (error) {
      if (isUniqueViolation(error)) return; // delivered again
      throw error;
    }
    if (!event.startsWith('bot.')) return;
    const botId = body.data?.bot?.id;
    if (typeof botId !== 'string') return;
    const status = body.data?.data;
    const code =
      typeof status?.code === 'string'
        ? status.code
        : event.slice('bot.'.length);
    const at =
      typeof status?.updated_at === 'string' &&
      !Number.isNaN(Date.parse(status.updated_at))
        ? new Date(status.updated_at)
        : new Date();
    const applied = await this.bots.applyStatus(
      botId,
      {
        code,
        subCode: typeof status?.sub_code === 'string' ? status.sub_code : null,
        at,
      },
      delivery.organizationId,
    );
    if (!applied) {
      this.logger.debug(`Recall's ${event} for ${botId} changed nothing`);
    }
  }
}
