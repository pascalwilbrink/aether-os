import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';

import { BotsService } from '@synaxis/bots';
import { Public, runWithLogContext, SkipRateLimit } from '@synaxis/core';

import { LiveTranscriptsService } from './live-transcripts.service.js';
import { parseRealtimeEvent } from './recall-realtime.js';

/**
 * Recall.ai's real-time events for a bot sent with `live_transcript`
 * (docs/synaxis.md, Live transcripts and rooms), straight from Recall: the
 * bot's own token in the query (Recall's query-token option; Proxenos
 * keeps the workspace's signing secret, and a live transcript is too many
 * requests to pass through its webhooks). Recall retries anything but a
 * 2xx every second, so whatever isn't a live bot's words is acknowledged
 * and dropped.
 */
@Controller('recall/realtime')
export class RecallRealtimeController {
  constructor(
    private readonly bots: BotsService,
    private readonly live: LiveTranscriptsService,
  ) {}

  @Post(':botId')
  @Public()
  @SkipRateLimit()
  @HttpCode(204)
  async event(
    @Param('botId', new ParseUUIDPipe()) botId: string,
    @Query('token') token: string | undefined,
    @Body() body: unknown,
  ): Promise<void> {
    const source = token ? await this.bots.liveSource(botId, token) : null;
    if (!source)
      throw new UnauthorizedException('Not a live transcript of a bot');
    const delivery = parseRealtimeEvent(body);
    if (!source.live || !delivery) return;
    const { bot } = source;
    await runWithLogContext(
      { organizationId: bot.organizationId },
      async () => {
        const meeting = await this.bots.meetingOf(bot.meetingId);
        if (!meeting) return;
        await this.live.append(
          {
            botId: bot.id,
            organizationId: bot.organizationId,
            meetingId: bot.meetingId,
            channelId: bot.channelId,
            provider: bot.provider ?? 'recall',
          },
          meeting,
          delivery,
        );
      },
    );
  }
}
