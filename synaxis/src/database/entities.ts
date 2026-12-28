import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  AttendanceEntity,
  BotEntity,
  MeetingChangeEntity,
  MeetingChannelEntity,
  MeetingEntity,
  MeetingParticipantEntity,
  MeetingSettingsEntity,
  RecordingEntity,
  TranscriptEntity,
  TranscriptSegmentEntity,
  TranscriptSpeakerEntity,
} from '../../libs/meetings/src/entities/index.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  MeetingEntity,
  MeetingParticipantEntity,
  MeetingChannelEntity,
  MeetingSettingsEntity,
  MeetingChangeEntity,
  BotEntity,
  RecordingEntity,
  TranscriptEntity,
  TranscriptSpeakerEntity,
  TranscriptSegmentEntity,
  AttendanceEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];
