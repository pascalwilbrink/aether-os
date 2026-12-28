import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import {
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
} from '@synaxis/core';

import { BotsService } from './bots.service.js';
import {
  BotListResponse,
  BotParams,
  BotRequest,
  BotResponse,
  MeetingBotsParams,
} from './dto/bot.dto.js';

/** A meeting's bots; `MeetingAccess` checks the meeting's own permission. */
@Controller('organizations/:organizationId/meetings/:meetingId/bots')
export class BotsController {
  constructor(private readonly bots: BotsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(BotListResponse)
  list(@Param() { organizationId, meetingId }: MeetingBotsParams) {
    return this.bots.list(organizationId, meetingId);
  }

  @Post()
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.ACCEPTED)
  @ZodSerializerDto(BotResponse)
  send(
    @Param() { organizationId, meetingId }: MeetingBotsParams,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: BotRequest,
  ) {
    if (!idempotencyKey || !/^.{1,200}$/.test(idempotencyKey)) {
      throw new ValidationProblemException([
        {
          pointer: null,
          parameter: 'Idempotency-Key',
          code: 'REQUIRED',
          detail:
            'Sending a bot takes an Idempotency-Key of 1 to 200 characters.',
        },
      ]);
    }
    return this.bots.send(organizationId, meetingId, body, idempotencyKey);
  }

  @Post(':botId/leave')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(BotResponse)
  leave(@Param() { organizationId, meetingId, botId }: BotParams) {
    return this.bots.leave(organizationId, meetingId, botId);
  }
}
