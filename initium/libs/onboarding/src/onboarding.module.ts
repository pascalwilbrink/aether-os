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
  HttpPolisGateway,
  HttpPylonGateway,
  PolisGateway,
  PylonGateway,
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from './upstream/index.js';

/** Onboardings, their steps, and Polis and Pylon behind their gateways. */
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
        timeoutMs: config.get('UPSTREAM_TIMEOUT_MS', { infer: true }),
      }),
    },
    { provide: PolisGateway, useClass: HttpPolisGateway },
    { provide: PylonGateway, useClass: HttpPylonGateway },
  ],
})
export class OnboardingModule {}
