import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  createZodDto,
  PlatformAccess,
  zCreateMeetingSessionPath,
  zEndMeetingSessionPath,
  zListMeetingSessionMessagesQuery,
  zMeetingSessionRequest,
  zSessionPeopleRequest,
  ZodSerializerDto,
} from '@hephaestus/core';

import { SessionMessagePage } from './dto/session-message-page.response.js';
import { SessionResponse } from './dto/session.response.js';
import { SessionsService } from './sessions.service.js';

class MeetingSessionsParams extends createZodDto(zCreateMeetingSessionPath) {}
class MeetingSessionParams extends createZodDto(zEndMeetingSessionPath) {}
class MeetingSessionRequest extends createZodDto(zMeetingSessionRequest) {}
class SessionPeopleRequest extends createZodDto(zSessionPeopleRequest) {}
class MeetingSessionMessagesQuery extends createZodDto(
  zListMeetingSessionMessagesQuery,
) {}

/**
 * For Synaxis, with its own token: the sessions of meetings with agents
 * (../../../../docs/synaxis.md, Agent meetings on Hephaestus).
 */
@Controller('organizations/:organizationId/meeting-sessions')
export class MeetingSessionsController {
  constructor(private readonly sessions: SessionsService) {}

  /** 201 for a new session, 200 for the meeting's first. */
  @Post()
  @Created()
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(SessionResponse)
  async open(
    @Param() { organizationId }: MeetingSessionsParams,
    @Body() body: MeetingSessionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { session, created } = await this.sessions.openForMeeting(
      organizationId,
      body,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return session;
  }

  @Put(':sessionId/people')
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(SessionResponse)
  people(
    @Param() { organizationId, sessionId }: MeetingSessionParams,
    @Body() body: SessionPeopleRequest,
  ) {
    return this.sessions.setPeople(organizationId, sessionId, body.people);
  }

  @Get(':sessionId/messages')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(SessionMessagePage)
  messages(
    @Param() { organizationId, sessionId }: MeetingSessionParams,
    @Query() query: MeetingSessionMessagesQuery,
  ) {
    return this.sessions.meetingMessages(organizationId, sessionId, query);
  }

  @Post(':sessionId/end')
  @HttpCode(HttpStatus.OK)
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(SessionResponse)
  end(@Param() { organizationId, sessionId }: MeetingSessionParams) {
    return this.sessions.endMeeting(organizationId, sessionId);
  }
}
