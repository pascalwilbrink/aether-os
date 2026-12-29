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
    AttendanceService,
    ConversationCollector,
    LiveTranscriptsService,
    MediaCollector,
    MediaMapper,
    MediaPurge,
    RecordingsService,
    TranscriptsService,
  ],
  exports: [MediaCollector, ConversationCollector],
})
export class MediaModule {}
