import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@initium/core';

import { OnboardingController } from './onboarding.controller.js';
import { OnboardingEntity } from './onboarding.entity.js';
import { OnboardingMapper } from './onboarding.mapper.js';
import { OnboardingService } from './onboarding.service.js';
import { OnboardingStore } from './onboarding.store.js';
import {
  HttpKairosGateway,
  HttpPolisGateway,
  HttpProxenosGateway,
  HttpPylonGateway,
  KairosGateway,
  ProxenosGateway,
  PolisGateway,
  PylonGateway,
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from './upstream/index.js';

/** Onboardings, their steps, and Polis, Pylon, Kairos and Proxenos behind their gateways. */
@Module({
  imports: [TypeOrmModule.forFeature([OnboardingEntity])],
  controllers: [OnboardingController],
  providers: [
    OnboardingService,
    OnboardingStore,
    OnboardingMapper,
    {
      provide: UPSTREAM_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): UpstreamOptions => ({
        polisUrl: config.get('POLIS_URL', { infer: true }),
        pylonUrl: config.get('PYLON_URL', { infer: true }),
        kairosUrl: config.get('KAIROS_URL', { infer: true }),
        proxenosUrl: config.get('PROXENOS_URL', { infer: true }),
        timeoutMs: config.get('UPSTREAM_TIMEOUT_MS', { infer: true }),
      }),
    },
    { provide: PolisGateway, useClass: HttpPolisGateway },
    { provide: PylonGateway, useClass: HttpPylonGateway },
    { provide: KairosGateway, useClass: HttpKairosGateway },
    { provide: ProxenosGateway, useClass: HttpProxenosGateway },
  ],
})
export class OnboardingModule {}
