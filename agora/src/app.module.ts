import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AGORA_PUBLISHED_EVENTS,
  agoraConfigModule,
  AgoraEventsModule,
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  serviceCheck,
  type Env,
  AccessChangesModule,
  ACCESS_CHANGE_EVENTS,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
} from '@agora/core';
import { AgentsModule } from '@agora/agents';
import {
  CandidatesModule,
  HEPHAESTUS_SUBSCRIPTIONS,
  KRITERION_SUBSCRIPTIONS,
  SIGNAL_SUBSCRIPTIONS,
} from '@agora/candidates';
import { CouncilsModule } from '@agora/councils';
import { SkillsModule } from '@agora/skills';

// Validation, the /v1 prefix and problem details: configureHttpApp (server.ts).
@Module({
  imports: [
    agoraConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'agora',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        serviceCheck(
          'hephaestus',
          config.get('HEPHAESTUS_URL', { infer: true }),
        ),
        serviceCheck('pylon', config.get('PYLON_URL', { infer: true })),
        serviceCheck('themis', config.get('THEMIS_URL', { infer: true })),
      ],
    }),
    // Publishes Agora's events to agora.events through the outbox; follows
    // Kriterion's comparisons for skill candidates, and asks for them.
    EventsModule.forRoot({
      service: 'agora',
      publish: [...AGORA_PUBLISHED_EVENTS, TENANT_PURGE_COMPLETED],
      // Polis's access changes, through the inbox (AccessChangesModule).
      subscribe: {
        polis: [...ACCESS_CHANGE_EVENTS, ...TENANT_PURGE_SUBSCRIPTIONS],
        kriterion: [...KRITERION_SUBSCRIPTIONS, ...SIGNAL_SUBSCRIPTIONS],
        hephaestus: HEPHAESTUS_SUBSCRIPTIONS,
      },
      send: {
        kriterion: ['evaluation-comparison.create', 'suite.create-from-tasks'],
        hephaestus: ['task.create'],
      },
      rabbitmq: {
        inject: [ConfigService],
        useFactory: (config: ConfigService<Env, true>) => ({
          url: config.get('RABBITMQ_URL', { infer: true }),
          relayIntervalMs: config.get('OUTBOX_RELAY_INTERVAL_MS', {
            infer: true,
          }),
        }),
      },
    }),
    // Deleting what it keeps of an organization or project Polis deleted
    // (docs/deletion.md), then telling Polis.
    TenantPurgeModule.forRoot(),
    // Refusing tokens issued before Polis revoked or changed the principal's
    // access (docs/identity.md, Revocation).
    AccessChangesModule.forRoot(),
    // Pistis tokens on every request, and the permission table (Krepis).
    AuthModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        issuer: config.get('PISTIS_ISSUER', { infer: true }),
        jwks: config.get('PISTIS_JWKS', { infer: true }),
      }),
    }),
    // Rate limits (docs/api.md), counted in Agora's database so every
    // instance shares them.
    RateLimitModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const perMinute = config.get('RATE_LIMIT_DEFAULT', { infer: true });
        return {
          store: 'postgres' as const,
          default:
            perMinute > 0 ? { limit: perMinute, windowSeconds: 60 } : undefined,
          overrides: config.get('RATE_LIMITS', { infer: true }),
          trustProxy: config.get('TRUST_PROXY', { infer: true }),
        };
      },
    }),
    AgoraEventsModule,
    AgentsModule,
    CouncilsModule,
    SkillsModule,
    CandidatesModule,
  ],
})
export class AppModule {}
