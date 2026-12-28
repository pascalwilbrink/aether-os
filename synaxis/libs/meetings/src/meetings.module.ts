import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ClientCredentialsServiceTokens, type Env } from '@synaxis/core';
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
import {
  HephaestusConversations,
  MeetingConversations,
  UnconfiguredMeetingConversations,
} from './meeting-conversations.js';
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
    {
      provide: MeetingConversations,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MeetingConversations => {
        const url = config.get('HEPHAESTUS_URL', { infer: true });
        return url
          ? new HephaestusConversations(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'platform:read platform:manage',
              }),
            )
          : new UnconfiguredMeetingConversations();
      },
    },
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
  exports: [
    MeetingConversations,
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
})
export class MeetingsModule {}
