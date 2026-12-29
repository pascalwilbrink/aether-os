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
import { RoomRecorder } from './room-recorder.js';

/**
 * LiveKit's webhooks for the rooms Synaxis opened (docs/synaxis.md, Live
 * transcripts and rooms): signed with Synaxis's API secret over the body
 * (`application/webhook+json`, read as text so the bytes are the ones
 * signed). People joining and leaving become the meeting's attendance, an
 * ended recording is collected; anything else is acknowledged and dropped.
 */
@Controller('livekit/webhook')
export class LiveKitWebhookController {
  constructor(
    private readonly rooms: RoomProvider,
    private readonly attendance: AttendanceService,
    private readonly recorder: RoomRecorder,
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
    let event;
    try {
      event = await this.rooms.webhook(body, authorization);
    } catch (error) {
      if (error instanceof RoomWebhookRefusedError) {
        throw new UnauthorizedException('Not signed by LiveKit');
      }
      throw error;
    }
    if (!event) return;
    if (event.kind === 'recording_ended') {
      await this.recorder.ended(event.egressId);
      return;
    }
    await runWithLogContext({}, () => this.attendance.recordPresence(event));
  }
}
