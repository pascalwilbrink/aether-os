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
import { MeetingChannelRuntime } from './meeting-channel-runtime.js';
import { MeetingRoomsController } from './meeting-rooms.controller.js';
import { MeetingRoomsService } from './meeting-rooms.service.js';
import {
  LiveKitRooms,
  RoomProvider,
  UnconfiguredRooms,
} from './meeting-rooms.js';
import {
  EchoTranscriber,
  RoomTranscriber,
  UnconfiguredRoomTranscriber,
} from './room-transcriber.js';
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
    MeetingRoomsController,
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
    {
      provide: RoomProvider,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): RoomProvider => {
        const url = config.get('LIVEKIT_URL', { infer: true });
        const key = config.get('LIVEKIT_API_KEY', { infer: true });
        const secret = config.get('LIVEKIT_API_SECRET', { infer: true });
        if (!url) return new UnconfiguredRooms();
        if (!key || !secret) {
          throw new Error(
            'LIVEKIT_URL needs LIVEKIT_API_KEY and LIVEKIT_API_SECRET',
          );
        }
        // Recorded only when egress writes into storage Synaxis reads.
        return new LiveKitRooms(
          url,
          key,
          secret,
          Boolean(config.get('ROOM_RECORDINGS_S3_BUCKET', { infer: true })),
        );
      },
    },
    {
      provide: RoomTranscriber,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): RoomTranscriber => {
        const url = config.get('ECHO_URL', { infer: true });
        return url
          ? new EchoTranscriber(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'platform:manage',
              }),
            )
          : new UnconfiguredRoomTranscriber();
      },
    },
    MeetingChannelRuntime,
    MeetingRoomsService,
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
  exports: [
    MeetingConversations,
    RoomProvider,
    RoomTranscriber,
    MeetingAccess,
    MeetingChangesService,
    MeetingMapper,
    MeetingSettingsService,
    MeetingsService,
  ],
})
export class MeetingsModule {}
