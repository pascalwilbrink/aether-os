import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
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
  ETag,
  RequirePermission,
  ValidationProblemException,
  ZodSerializerDto,
} from '@synaxis/core';

import {
  ChannelParams,
  ChannelRequest,
  ListMeetingsQuery,
  MeetingChannelsParams,
  MeetingPage,
  MeetingParams,
  MeetingParticipantsParams,
  MeetingRequest,
  MeetingResponse,
  MeetingTransitionRequest,
  MeetingUpdate,
  OrganizationParams,
  ParticipantParams,
  ParticipantRequest,
  ParticipantUpdate,
} from './dto/meeting.dto.js';
import { MeetingsService } from './meetings.service.js';

/**
 * Meetings, their participants and channels. The routes only check the
 * organization (`org:read`): whether the caller may read or change a
 * meeting depends on its project, which `MeetingAccess` checks.
 */
@Controller('organizations/:organizationId/meetings')
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingPage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListMeetingsQuery,
  ) {
    return this.meetings.list(organizationId, query);
  }

  /** 201 for a new meeting, 200 for the one this `Idempotency-Key` made before. */
  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  async create(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: MeetingRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (idempotencyKey !== undefined && !/^.{1,200}$/.test(idempotencyKey)) {
      throw new ValidationProblemException([
        {
          pointer: null,
          parameter: 'Idempotency-Key',
          code: 'INVALID',
          detail: 'An Idempotency-Key has 1 to 200 characters.',
        },
      ]);
    }
    const { meeting, created } = await this.meetings.create(
      organizationId,
      body,
      idempotencyKey,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return meeting;
  }

  @Get(':meetingId')
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  get(@Param() { organizationId, meetingId }: MeetingParams) {
    return this.meetings.get(organizationId, meetingId);
  }

  @Put(':meetingId')
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  update(
    @Param() { organizationId, meetingId }: MeetingParams,
    @Body() body: MeetingUpdate,
  ) {
    return this.meetings.update(organizationId, meetingId, body);
  }

  @Post(':meetingId/transitions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  transition(
    @Param() { organizationId, meetingId }: MeetingParams,
    @Body() body: MeetingTransitionRequest,
  ) {
    return this.meetings.transition(organizationId, meetingId, body.action);
  }

  @Post(':meetingId/participants')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  addParticipant(
    @Param() { organizationId, meetingId }: MeetingParticipantsParams,
    @Body() body: ParticipantRequest,
  ) {
    return this.meetings.addParticipant(organizationId, meetingId, body);
  }

  @Put(':meetingId/participants/:participantId')
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  updateParticipant(
    @Param() { organizationId, meetingId, participantId }: ParticipantParams,
    @Body() body: ParticipantUpdate,
  ) {
    return this.meetings.updateParticipant(
      organizationId,
      meetingId,
      participantId,
      body,
    );
  }

  @Delete(':meetingId/participants/:participantId')
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  removeParticipant(
    @Param() { organizationId, meetingId, participantId }: ParticipantParams,
  ) {
    return this.meetings.removeParticipant(
      organizationId,
      meetingId,
      participantId,
    );
  }

  @Post(':meetingId/channels')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  addChannel(
    @Param() { organizationId, meetingId }: MeetingChannelsParams,
    @Body() body: ChannelRequest,
  ) {
    return this.meetings.addChannel(organizationId, meetingId, body);
  }

  @Delete(':meetingId/channels/:channelId')
  @RequirePermission('org:read')
  @ZodSerializerDto(MeetingResponse)
  @ETag()
  removeChannel(
    @Param() { organizationId, meetingId, channelId }: ChannelParams,
  ) {
    return this.meetings.removeChannel(organizationId, meetingId, channelId);
  }
}
