import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@initium/core';
import {
  HttpPolisGateway,
  KitProjects,
  PolisGateway,
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from '@initium/onboarding';

import { HttpPlanGateway } from './http-plan.gateway.js';
import { PlanApplicationEntity } from './plan-application.entity.js';
import { PlanApplicationsController } from './plan-applications.controller.js';
import { PlanApplicationsMapper } from './plan-applications.mapper.js';
import {
  APPLICATION_OPTIONS,
  PlanApplicationsService,
  type ApplicationOptions,
} from './plan-applications.service.js';
import { PlanGateway } from './plan-gateway.js';

/**
 * Archeion's provisioning plans applied, with Polis, Agora, Hephaestus and
 * Proxenos behind gateways. Global for `KitProjects`, which the onboarding's
 * project step uses without importing this module.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([PlanApplicationEntity])],
  controllers: [PlanApplicationsController],
  providers: [
    PlanApplicationsService,
    PlanApplicationsMapper,
    {
      provide: UPSTREAM_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): UpstreamOptions => ({
        polisUrl: config.get('POLIS_URL', { infer: true }),
        pylonUrl: config.get('PYLON_URL', { infer: true }),
        kairosUrl: config.get('KAIROS_URL', { infer: true }),
        archeionUrl: config.get('ARCHEION_URL', { infer: true }),
        agoraUrl: config.get('AGORA_URL', { infer: true }),
        hephaestusUrl: config.get('HEPHAESTUS_URL', { infer: true }),
        proxenosUrl: config.get('PROXENOS_URL', { infer: true }),
        ergonUrl: config.get('ERGON_URL', { infer: true }),
        themisUrl: config.get('THEMIS_URL', { infer: true }),
        epistemeUrl: config.get('EPISTEME_URL', { infer: true }),
        pistisUrl: config.get('PISTIS_URL', { infer: true }),
        timeoutMs: config.get('UPSTREAM_TIMEOUT_MS', { infer: true }),
      }),
    },
    {
      provide: APPLICATION_OPTIONS,
      useValue: {
        agentCopyWaitMs: 1000,
        agentCopyAttempts: 10,
      } satisfies ApplicationOptions,
    },
    { provide: PolisGateway, useClass: HttpPolisGateway },
    { provide: PlanGateway, useClass: HttpPlanGateway },
    {
      provide: KitProjects,
      inject: [PlanApplicationsService],
      useFactory: (applications: PlanApplicationsService): KitProjects => ({
        make: (organizationId, caller, request, idempotencyKey) =>
          applications.projectFromKit(
            organizationId,
            caller,
            request,
            idempotencyKey,
          ),
      }),
    },
  ],
  exports: [KitProjects],
})
export class PlanApplicationsModule {}
