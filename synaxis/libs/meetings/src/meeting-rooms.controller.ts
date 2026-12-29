import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import { RequirePermission, ZodSerializerDto } from '@synaxis/core';

import { JoinRoomParams, RoomJoinResponse } from './dto/meeting.dto.js';
import { MeetingRoomsService } from './meeting-rooms.service.js';

/** Joining a meeting's room; who may is checked by `MeetingRoomsService`. */
@Controller('organizations/:organizationId/meetings')
export class MeetingRoomsController {
  constructor(private readonly rooms: MeetingRoomsService) {}

  @Post(':meetingId/channels/:channelId/join')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(RoomJoinResponse)
  join(@Param() { organizationId, meetingId, channelId }: JoinRoomParams) {
    return this.rooms.join(organizationId, meetingId, channelId);
  }
}
