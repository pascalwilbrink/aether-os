import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

import { Public, runWithLogContext, SkipRateLimit } from '@synaxis/core';
import { RoomProvider, RoomWebhookRefusedError } from '@synaxis/meetings';

import { AttendanceService } from './attendance.service.js';

/**
 * LiveKit's webhooks for the rooms Synaxis opened (docs/synaxis.md, Live
 * transcripts and rooms): signed with Synaxis's API secret over the body
 * (`application/webhook+json`, read as text so the bytes are the ones
 * signed). People joining and leaving become the meeting's attendance;
 * anything else is acknowledged and dropped.
 */
@Controller('livekit/webhook')
export class LiveKitWebhookController {
  constructor(
    private readonly rooms: RoomProvider,
    private readonly attendance: AttendanceService,
  ) {}

  @Post()
  @Public()
  @SkipRateLimit()
  @HttpCode(204)
  async receive(
    @Req() request: Request,
    @Headers('authorization') authorization: string | undefined,
  ): Promise<void> {
    const body = typeof request.body === 'string' ? request.body : '';
    let presence;
    try {
      presence = await this.rooms.presence(body, authorization);
    } catch (error) {
      if (error instanceof RoomWebhookRefusedError) {
        throw new UnauthorizedException('Not signed by LiveKit');
      }
      throw error;
    }
    if (!presence) return;
    await runWithLogContext({}, () => this.attendance.recordPresence(presence));
  }
}
