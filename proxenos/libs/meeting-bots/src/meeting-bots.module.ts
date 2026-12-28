import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  OpenBaoSecretStore,
  SecretStore,
  UnconfiguredSecretStore,
  type Env,
} from '@proxenos/core';
import { TenancyModule } from '@proxenos/tenancy';

import { HttpRecallApi } from './http-recall-api.js';
import { MeetingBotEntity } from './meeting-bot.entity.js';
import {
  MeetingBotsController,
  RecallConnectionController,
  RecallWebhooksController,
} from './meeting-bots.controller.js';
import { MeetingBotsService } from './meeting-bots.service.js';
import { RecallApi } from './recall-api.js';
import { RecallConnectionEntity } from './recall-connection.entity.js';
import { RecallConnectionsService } from './recall-connections.service.js';
import { RecallDeliveryEntity } from './recall-delivery.entity.js';
import { RecallPurge } from './recall-purge.js';
import { RecallWebhooksService } from './recall-webhooks.service.js';

/** Meeting bots through Recall.ai (`../../docs/synaxis.md`, Providers). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      RecallConnectionEntity,
      MeetingBotEntity,
      RecallDeliveryEntity,
    ]),
    TenancyModule,
  ],
  controllers: [
    RecallConnectionController,
    MeetingBotsController,
    RecallWebhooksController,
  ],
  providers: [
    {
      provide: SecretStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const address = config.get('OPENBAO_ADDR', { infer: true });
        const token = config.get('OPENBAO_TOKEN', { infer: true });
        return address && token
          ? new OpenBaoSecretStore({
              address,
              token,
              mount: config.get('OPENBAO_KV_MOUNT', { infer: true }),
            })
          : new UnconfiguredSecretStore();
      },
    },
    {
      provide: RecallApi,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new HttpRecallApi(config.get('RECALL_API_URL', { infer: true })),
    },
    RecallConnectionsService,
    MeetingBotsService,
    RecallWebhooksService,
    RecallPurge,
  ],
})
export class MeetingBotsModule {}
