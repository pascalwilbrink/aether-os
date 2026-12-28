import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@synaxis/core';
import type {
  AttendanceEntity,
  MeetingEntity,
  RecordingEntity,
  TranscriptEntity,
  TranscriptSegmentEntity,
} from '@synaxis/meetings';

import { suggestedParticipant, type SpeakerCandidate } from './speakers.js';

/** The participants a speaker may be mapped to: those not removed. */
export function candidatesOf(meeting: MeetingEntity): SpeakerCandidate[] {
  return meeting.participants
    .filter((p) => p.status !== 'removed')
    .map((p) => ({ id: p.id, displayName: p.displayName, email: p.email }));
}

/** Recordings, transcripts and attendance to their API shapes. */
@Injectable()
export class MediaMapper {
  recording(entity: RecordingEntity): ApiTypes.Recording {
    return {
      id: entity.id,
      meetingId: entity.meetingId,
      channelId: entity.channelId,
      botId: entity.botId,
      medium: entity.medium,
      format: entity.format,
      provider: entity.provider,
      status: entity.status,
      failure: entity.failure,
      sizeBytes: entity.sizeBytes,
      sha256: entity.sha256,
      createdAt: entity.createdAt.toISOString(),
      version: entity.version,
    };
  }

  transcript(
    entity: TranscriptEntity,
    candidates: SpeakerCandidate[],
  ): ApiTypes.Transcript {
    return {
      id: entity.id,
      meetingId: entity.meetingId,
      channelId: entity.channelId,
      botId: entity.botId,
      kind: entity.kind,
      provider: entity.provider,
      language: entity.language,
      status: entity.status,
      current: entity.current,
      segmentCount: entity.segmentCount,
      speakers: [...(entity.speakers ?? [])]
        .sort(
          (a, b) =>
            a.label.localeCompare(b.label) ||
            a.speakerKey.localeCompare(b.speakerKey),
        )
        .map((speaker) => ({
          speakerKey: speaker.speakerKey,
          label: speaker.label,
          participantId: speaker.participantId,
          mappedBy: speaker.mappedBy,
          suggestedParticipantId: speaker.participantId
            ? null
            : suggestedParticipant(speaker.label, candidates),
        })),
      createdAt: entity.createdAt.toISOString(),
      version: entity.version,
    };
  }

  segment(entity: TranscriptSegmentEntity): ApiTypes.Segment {
    return {
      ordinal: entity.ordinal,
      speakerKey: entity.speakerKey,
      startMs: entity.startMs,
      endMs: entity.endMs,
      text: entity.text,
    };
  }

  attendance(entity: AttendanceEntity): ApiTypes.Attendance {
    return {
      id: entity.id,
      channelId: entity.channelId,
      participantId: entity.participantId,
      speakerKey: entity.speakerKey,
      name: entity.name,
      action: entity.action,
      at: entity.at.toISOString(),
    };
  }
}
