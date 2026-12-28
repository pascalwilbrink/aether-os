import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TenancyModule } from '@synaxis/tenancy';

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
} from './entities/index.js';
import { MeetingAccess } from './meeting-access.service.js';
import { MeetingChangesService } from './meeting-changes.service.js';
import { MeetingSettingsController } from './meeting-settings.controller.js';
import { MeetingSettingsService } from './meeting-settings.service.js';
import { MeetingStreamController } from './meeting-stream.controller.js';
import { MeetingMapper } from './meeting.mapper.js';
import { MeetingsController } from './meetings.controller.js';
import { MeetingsService } from './meetings.service.js';

@Module({
  imports: [
    TenancyModule,
    TypeOrmModule.forFeature([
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
    ]),
  ],
  controllers: [
    MeetingsController,
    MeetingStreamController,
    MeetingSettingsController,
  ],
  providers: [
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
  exports: [
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
})
export class MeetingsModule {}
