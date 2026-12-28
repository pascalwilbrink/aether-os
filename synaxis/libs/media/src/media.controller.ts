import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { RequirePermission, ZodSerializerDto } from '@synaxis/core';

import { AttendanceService } from './attendance.service.js';
import {
  AttendancePageResponse,
  AttendanceQuery,
  DownloadLinkResponse,
  MeetingMediaParams,
  RecordingListResponse,
  RecordingParams,
  RecordingResponse,
  SegmentPageResponse,
  SegmentsQuery,
  SpeakerMappingRequest,
  SpeakerParams,
  TranscriptDownloadParams,
  TranscriptDownloadQuery,
  TranscriptListResponse,
  TranscriptParams,
  TranscriptResponse,
} from './dto/media.dto.js';
import { RecordingsService } from './recordings.service.js';
import { TranscriptsService } from './transcripts.service.js';

/** A meeting's attendance, recordings and transcripts; `MeetingAccess` checks the meeting. */
@Controller('organizations/:organizationId/meetings/:meetingId')
export class MediaController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly recordings: RecordingsService,
    private readonly transcripts: TranscriptsService,
  ) {}

  @Get('attendance')
  @RequirePermission('org:read')
  @ZodSerializerDto(AttendancePageResponse)
  listAttendance(
    @Param() { organizationId, meetingId }: MeetingMediaParams,
    @Query() query: AttendanceQuery,
  ) {
    return this.attendance.list(organizationId, meetingId, {
      limit: query.limit ?? 50,
      cursor: query.cursor,
    });
  }

  @Get('recordings')
  @RequirePermission('org:read')
  @ZodSerializerDto(RecordingListResponse)
  listRecordings(@Param() { organizationId, meetingId }: MeetingMediaParams) {
    return this.recordings.list(organizationId, meetingId);
  }

  @Delete('recordings/:recordingId')
  @RequirePermission('org:read')
  @ZodSerializerDto(RecordingResponse)
  deleteRecording(
    @Param() { organizationId, meetingId, recordingId }: RecordingParams,
  ) {
    return this.recordings.delete(organizationId, meetingId, recordingId);
  }

  @Get('recordings/:recordingId/download')
  @RequirePermission('org:read')
  @ZodSerializerDto(DownloadLinkResponse)
  downloadRecording(
    @Param() { organizationId, meetingId, recordingId }: RecordingParams,
  ) {
    return this.recordings.download(organizationId, meetingId, recordingId);
  }

  @Get('transcripts')
  @RequirePermission('org:read')
  @ZodSerializerDto(TranscriptListResponse)
  listTranscripts(@Param() { organizationId, meetingId }: MeetingMediaParams) {
    return this.transcripts.list(organizationId, meetingId);
  }

  @Get('transcripts/:transcriptId')
  @RequirePermission('org:read')
  @ZodSerializerDto(TranscriptResponse)
  getTranscript(
    @Param() { organizationId, meetingId, transcriptId }: TranscriptParams,
  ) {
    return this.transcripts.get(organizationId, meetingId, transcriptId);
  }

  @Get('transcripts/:transcriptId/segments')
  @RequirePermission('org:read')
  @ZodSerializerDto(SegmentPageResponse)
  listSegments(
    @Param() { organizationId, meetingId, transcriptId }: TranscriptParams,
    @Query() query: SegmentsQuery,
  ) {
    return this.transcripts.listSegments(
      organizationId,
      meetingId,
      transcriptId,
      query.after ?? -1,
      query.limit ?? 200,
    );
  }

  @Put('transcripts/:transcriptId/speakers/:speakerKey')
  @RequirePermission('org:read')
  @ZodSerializerDto(TranscriptResponse)
  mapSpeaker(
    @Param()
    { organizationId, meetingId, transcriptId, speakerKey }: SpeakerParams,
    @Body() body: SpeakerMappingRequest,
  ) {
    return this.transcripts.mapSpeaker(
      organizationId,
      meetingId,
      transcriptId,
      speakerKey,
      body.participantId,
    );
  }

  @Get('transcripts/:transcriptId/download')
  @RequirePermission('org:read')
  async downloadTranscript(
    @Param()
    { organizationId, meetingId, transcriptId }: TranscriptDownloadParams,
    @Query() query: TranscriptDownloadQuery,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.transcripts.download(
      organizationId,
      meetingId,
      transcriptId,
      query.format ?? 'markdown',
    );
    response
      .status(200)
      .setHeader('content-type', file.contentType)
      .setHeader(
        'content-disposition',
        `attachment; filename="${file.fileName}"`,
      )
      .setHeader('x-content-type-options', 'nosniff')
      .send(file.body);
  }
}
