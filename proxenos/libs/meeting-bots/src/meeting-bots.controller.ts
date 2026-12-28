import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Res,
  UnauthorizedException,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import {
  ETag,
  PlatformAccess,
  Public,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@proxenos/core';

import { MeetingBotMediaResponse } from './dto/meeting-bot-media.response.js';
import {
  MeetingBotParams,
  OrganizationParams,
} from './dto/meeting-bot.params.js';
import { MeetingBotRequestBody } from './dto/meeting-bot.request.js';
import { MeetingBotResponse } from './dto/meeting-bot.response.js';
import { RecallConnectionRequestBody } from './dto/recall-connection.request.js';
import { RecallConnectionResponse } from './dto/recall-connection.response.js';
import { MeetingBotsService } from './meeting-bots.service.js';
import { RecallConnectionsService } from './recall-connections.service.js';
import { RecallWebhooksService } from './recall-webhooks.service.js';

/** An organization's Recall.ai connection: its owners and admins. */
@Controller('organizations/:organizationId/meeting-providers/recall')
export class RecallConnectionController {
  constructor(private readonly connections: RecallConnectionsService) {}

  @Get()
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ETag()
  @ZodSerializerDto(RecallConnectionResponse)
  get(@Param() { organizationId }: OrganizationParams) {
    return this.connections.get(organizationId);
  }

  @Put()
  @RequirePermission('org:manage')
  @ETag()
  @ZodSerializerDto(RecallConnectionResponse)
  set(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: RecallConnectionRequestBody,
  ) {
    return this.connections.set(organizationId, body);
  }

  @Delete()
  @RequirePermission('org:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param() { organizationId }: OrganizationParams): Promise<void> {
    await this.connections.remove(organizationId);
  }
}

/** The bots Synaxis sends, with its own token. */
@Controller('organizations/:organizationId/meeting-bots')
export class MeetingBotsController {
  constructor(private readonly bots: MeetingBotsService) {}

  @Post()
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(MeetingBotResponse)
  async create(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: MeetingBotRequestBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { created, bot } = await this.bots.create(organizationId, body);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return bot;
  }

  @Get(':botId')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(MeetingBotResponse)
  find(@Param() { organizationId, botId }: MeetingBotParams) {
    return this.bots.find(organizationId, botId);
  }

  @Post(':botId/leave')
  @PlatformAccess('platform:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(
    @Param() { organizationId, botId }: MeetingBotParams,
  ): Promise<void> {
    await this.bots.leave(organizationId, botId);
  }

  @Get(':botId/media')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(MeetingBotMediaResponse)
  media(@Param() { organizationId, botId }: MeetingBotParams) {
    return this.bots.media(organizationId, botId);
  }

  @Delete(':botId/media')
  @PlatformAccess('platform:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMedia(
    @Param() { organizationId, botId }: MeetingBotParams,
  ): Promise<void> {
    await this.bots.deleteMedia(organizationId, botId);
  }
}

/** Recall.ai's webhooks, one URL per organization. */
@Controller('webhooks/recall')
export class RecallWebhooksController {
  constructor(private readonly webhooks: RecallWebhooksService) {}

  /** Deliveries Proxenos refuses count per address, as GitHub's do. */
  @Post(':organizationId')
  @Public()
  @RateLimit({
    name: 'webhooks.recall.refused',
    limit: 60,
    windowSeconds: 60,
    per: 'address',
    failuresOnly: true,
  })
  @HttpCode(HttpStatus.ACCEPTED)
  async receive(
    @Param() { organizationId }: OrganizationParams,
    @Req() request: RawBodyRequest<Request>,
  ): Promise<void> {
    const header = (name: string, max: number) => {
      const value =
        request.headers[`webhook-${name}`] ?? request.headers[`svix-${name}`];
      return typeof value === 'string' && value.length <= max ? value : null;
    };
    const id = header('id', 200);
    const timestamp = header('timestamp', 20);
    const signature = header('signature', 2000);
    if (!id || !timestamp || !signature || !request.rawBody) {
      throw new UnauthorizedException('Not a signed Recall.ai delivery');
    }
    await this.webhooks.receive({
      organizationId,
      id,
      timestamp,
      signature,
      rawBody: request.rawBody,
    });
  }
}
