import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  MeetingChangeEntity,
  MeetingChannelEntity,
  MeetingEntity,
  MeetingParticipantEntity,
  MeetingSettingsEntity,
} from '../../libs/meetings/src/entities/index.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  MeetingEntity,
  MeetingParticipantEntity,
  MeetingChannelEntity,
  MeetingSettingsEntity,
  MeetingChangeEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];
