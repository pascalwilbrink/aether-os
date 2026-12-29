import {
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { RequirePermission, SkipRateLimit } from '@synaxis/core';

import { MeetingParams } from './dto/meeting.dto.js';
import { MeetingChangesService } from './meeting-changes.service.js';
import { MeetingsService } from './meetings.service.js';

const KEEP_ALIVE_MS = 15_000;

/**
 * A meeting's changes as server-sent events (docs/synaxis.md, Real-time):
 * first the meeting as it is now (no ID), unless resuming with
 * `Last-Event-ID`, then each change as `event: meeting` with its ID, and a
 * live transcript's new segments as `event: segments`.
 * Refusals before the stream are problem details.
 */
@Controller('organizations/:organizationId/meetings')
export class MeetingStreamController {
  constructor(
    private readonly meetings: MeetingsService,
    private readonly changes: MeetingChangesService,
  ) {}

  @Get(':meetingId/stream')
  @RequirePermission('org:read')
  @SkipRateLimit()
  async stream(
    @Param() { organizationId, meetingId }: MeetingParams,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const meeting = await this.meetings.get(organizationId, meetingId);
    response.status(HttpStatus.OK);
    response.setHeader('content-type', 'text/event-stream; charset=utf-8');
    response.setHeader('cache-control', 'no-cache, no-transform');
    response.setHeader('x-accel-buffering', 'no');
    response.flushHeaders();
    const write = (frame: string) => {
      if (!response.writableEnded) response.write(frame);
    };
    if (!lastEventId) {
      write(`event: meeting\ndata: ${JSON.stringify(meeting)}\n\n`);
    }
    const subscription = this.changes.stream(meetingId, lastEventId).subscribe({
      next: (change) =>
        write(
          `id: ${change.id}\nevent: ${change.kind}\ndata: ${JSON.stringify(
            change.kind === 'meeting' ? change.meeting : change.segments,
          )}\n\n`,
        ),
      error: () => response.end(),
      complete: () => response.end(),
    });
    const keepAlive = setInterval(
      () => write(': keep-alive\n\n'),
      KEEP_ALIVE_MS,
    );
    response.on('close', () => {
      clearInterval(keepAlive);
      subscription.unsubscribe();
    });
  }
}
