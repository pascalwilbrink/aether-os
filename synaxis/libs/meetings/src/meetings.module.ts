import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TenancyModule } from '@synaxis/tenancy';

import {
  MeetingChangeEntity,
  MeetingChannelEntity,
  MeetingEntity,
  MeetingParticipantEntity,
  MeetingSettingsEntity,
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
  exports: [MeetingChangesService],
})
export class MeetingsModule {}
