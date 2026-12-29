import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ClientCredentialsServiceTokens, type Env } from '@synaxis/core';
import { BotEntity, MeetingsModule } from '@synaxis/meetings';

import { BotDispatcher } from './bot-dispatcher.js';
import { BotsController } from './bots.controller.js';
import { BotsService } from './bots.service.js';
import { MeetingBotProvider } from './meeting-bot-provider.js';
import {
  ProxenosRecallBots,
  UnconfiguredMeetingBotProvider,
} from './proxenos-recall-bots.js';

/** Bots, their dispatcher and the providers they go through. */
@Module({
  imports: [MeetingsModule, TypeOrmModule.forFeature([BotEntity])],
  controllers: [BotsController],
  providers: [
    {
      provide: MeetingBotProvider,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MeetingBotProvider => {
        const url = config.get('PROXENOS_URL', { infer: true });
        return url
          ? new ProxenosRecallBots(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'platform:read platform:manage',
              }),
              config.get('SYNAXIS_PUBLIC_URL', { infer: true }) ?? null,
            )
          : new UnconfiguredMeetingBotProvider();
      },
    },
    BotsService,
    BotDispatcher,
  ],
  exports: [BotsService, BotDispatcher, MeetingBotProvider],
})
export class BotsModule {}
