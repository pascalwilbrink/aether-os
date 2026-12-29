import {
  createZodDto,
  zAttendancePage,
  zDeleteMeetingRecordingPath,
  zDownloadLink,
  zDownloadMeetingTranscriptPath,
  zDownloadMeetingTranscriptQuery,
  zGetMeetingTranscriptPath,
  zListMeetingAttendancePath,
  zListMeetingAttendanceQuery,
  zListTranscriptSegmentsQuery,
  zMapTranscriptSpeakerPath,
  zPostRoomLiveSegmentsPath,
  zRecording,
  zRoomSegmentBatch,
  zRoomSegmentBatchResult,
  zRecordingList,
  zSegmentPage,
  zSpeakerMappingRequest,
  zTranscript,
  zTranscriptList,
} from '@synaxis/core';

export class MeetingMediaParams extends createZodDto(
  zListMeetingAttendancePath,
) {}
export class AttendanceQuery extends createZodDto(
  zListMeetingAttendanceQuery,
) {}
export class AttendancePageResponse extends createZodDto(zAttendancePage) {}
export class RecordingParams extends createZodDto(
  zDeleteMeetingRecordingPath,
) {}
export class RecordingResponse extends createZodDto(zRecording) {}
export class RecordingListResponse extends createZodDto(zRecordingList) {}
export class DownloadLinkResponse extends createZodDto(zDownloadLink) {}
export class TranscriptParams extends createZodDto(zGetMeetingTranscriptPath) {}
export class TranscriptResponse extends createZodDto(zTranscript) {}
export class TranscriptListResponse extends createZodDto(zTranscriptList) {}
export class SegmentsQuery extends createZodDto(zListTranscriptSegmentsQuery) {}
export class SegmentPageResponse extends createZodDto(zSegmentPage) {}
export class SpeakerParams extends createZodDto(zMapTranscriptSpeakerPath) {}
export class SpeakerMappingRequest extends createZodDto(
  zSpeakerMappingRequest,
) {}
export class TranscriptDownloadParams extends createZodDto(
  zDownloadMeetingTranscriptPath,
) {}
export class TranscriptDownloadQuery extends createZodDto(
  zDownloadMeetingTranscriptQuery,
) {}
export class RoomSegmentsParams extends createZodDto(
  zPostRoomLiveSegmentsPath,
) {}
export class RoomSegmentBatchRequest extends createZodDto(zRoomSegmentBatch) {}
export class RoomSegmentBatchResponse extends createZodDto(
  zRoomSegmentBatchResult,
) {}
