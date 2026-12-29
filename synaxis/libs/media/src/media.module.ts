import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BotsModule } from '@synaxis/bots';
import { ClientCredentialsServiceTokens, type Env } from '@synaxis/core';
import {
  AttendanceEntity,
  MeetingChannelEntity,
  MeetingsModule,
  RecordingEntity,
  TranscriptEntity,
  TranscriptSegmentEntity,
  TranscriptSpeakerEntity,
} from '@synaxis/meetings';

import { AttendanceService } from './attendance.service.js';
import { ConversationCollector } from './conversation-collector.js';
import { MediaCollector } from './media-collector.js';
import {
  LoculusMediaFiles,
  MediaFiles,
  UnconfiguredMediaFiles,
} from './media-files.js';
import { MediaPurge } from './media-purge.js';
import { MediaController } from './media.controller.js';
import { MediaMapper } from './media.mapper.js';
import { LiveTranscriptsService } from './live-transcripts.service.js';
import { LiveKitWebhookController } from './livekit-webhook.controller.js';
import { RecallRealtimeController } from './recall-realtime.controller.js';
import { RecordingsService } from './recordings.service.js';
import { RoomRecorder } from './room-recorder.js';
import { RoomSegmentsController } from './room-segments.controller.js';
import { RoomTranscription } from './room-transcription.js';
import {
  RoomRecordingStorage,
  S3RoomRecordingStorage,
  UnconfiguredRoomRecordingStorage,
} from './room-recording-storage.js';
import { TranscriptsService } from './transcripts.service.js';

/** Recordings, transcripts and attendance, and fetching bots' media into Loculus. */
@Module({
  imports: [
    MeetingsModule,
    BotsModule,
    TypeOrmModule.forFeature([
      MeetingChannelEntity,
      RecordingEntity,
      TranscriptEntity,
      TranscriptSpeakerEntity,
      TranscriptSegmentEntity,
      AttendanceEntity,
    ]),
  ],
  controllers: [
    MediaController,
    RecallRealtimeController,
    LiveKitWebhookController,
    RoomSegmentsController,
  ],
  providers: [
    {
      provide: MediaFiles,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MediaFiles => {
        const url = config.get('LOCULUS_URL', { infer: true });
        return url
          ? new LoculusMediaFiles(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'files:manage',
              }),
            )
          : new UnconfiguredMediaFiles();
      },
    },
    {
      provide: RoomRecordingStorage,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): RoomRecordingStorage => {
        const bucket = config.get('ROOM_RECORDINGS_S3_BUCKET', { infer: true });
        return bucket
          ? new S3RoomRecordingStorage({
              bucket,
              endpoint: config.get('ROOM_RECORDINGS_S3_ENDPOINT', {
                infer: true,
              }),
              region: config.get('ROOM_RECORDINGS_S3_REGION', { infer: true }),
              accessKeyId: config.get('ROOM_RECORDINGS_S3_ACCESS_KEY_ID', {
                infer: true,
              }),
              secretAccessKey: config.get(
                'ROOM_RECORDINGS_S3_SECRET_ACCESS_KEY',
                { infer: true },
              ),
            })
          : new UnconfiguredRoomRecordingStorage();
      },
    },
    AttendanceService,
    ConversationCollector,
    RoomRecorder,
    RoomTranscription,
    LiveTranscriptsService,
    MediaCollector,
    MediaMapper,
    MediaPurge,
    RecordingsService,
    TranscriptsService,
  ],
  exports: [
    MediaCollector,
    ConversationCollector,
    RoomRecorder,
    RoomTranscription,
  ],
})
export class MediaModule {}
