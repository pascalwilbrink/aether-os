import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@synaxis/core';

import {
  RoomSegmentBatchRequest,
  RoomSegmentBatchResponse,
  RoomSegmentsParams,
} from './dto/media.dto.js';
import { RoomTranscription } from './room-transcription.js';

/**
 * Echo's batches of what it heard in a room (docs/synaxis.md, Live
 * transcripts and rooms), with Echo's own token: only the channel's
 * current transcription is kept.
 */
@Controller(
  'organizations/:organizationId/meetings/:meetingId/channels/:channelId/live-segments',
)
export class RoomSegmentsController {
  constructor(private readonly transcription: RoomTranscription) {}

  @Post()
  @HttpCode(200)
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(RoomSegmentBatchResponse)
  post(
    @Param() { organizationId, meetingId, channelId }: RoomSegmentsParams,
    @Body() batch: RoomSegmentBatchRequest,
  ) {
    return this.transcription.receive(
      organizationId,
      meetingId,
      channelId,
      batch,
    );
  }
}
