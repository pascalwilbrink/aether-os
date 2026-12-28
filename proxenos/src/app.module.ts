import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  openBaoCheck,
  checkIf,
  PROXENOS_PUBLISHED_EVENTS,
  proxenosConfigModule,
  ProxenosEventsModule,
  serviceCheck,
  type Env,
  AccessChangesModule,
  RateLimitModule,
  ACCESS_CHANGE_EVENTS,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
} from '@proxenos/core';
import { InstallationsModule } from '@proxenos/installations';
import { MeetingBotsModule } from '@proxenos/meeting-bots';
import { RepositoriesModule } from '@proxenos/repositories';
import { WebhooksModule } from '@proxenos/webhooks';

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
@Module({
  imports: [
    proxenosConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'proxenos',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        ...checkIf(config.get('OPENBAO_ADDR', { infer: true }), (url) =>
          openBaoCheck(url, { required: true }),
        ),
      ],
    }),
    // Outbox and relay: events are published to proxenos.events on RabbitMQ.
    EventsModule.forRoot({
      service: 'proxenos',
      publish: [...PROXENOS_PUBLISHED_EVENTS, TENANT_PURGE_COMPLETED],
      // Polis's access changes, through the inbox (AccessChangesModule).
      subscribe: {
        polis: [...ACCESS_CHANGE_EVENTS, ...TENANT_PURGE_SUBSCRIPTIONS],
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
    // Rate limits (docs/api.md), counted in Proxenos's database so every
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
    ProxenosEventsModule,
    InstallationsModule,
    RepositoriesModule,
    WebhooksModule,
    MeetingBotsModule,
  ],
})
export class AppModule {}
