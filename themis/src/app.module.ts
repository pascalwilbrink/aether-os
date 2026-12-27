import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { BundlesModule } from '@themis/bundles';
import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  serviceCheck,
  THEMIS_PUBLISHED_EVENTS,
  ThemisEventsModule,
  themisConfigModule,
  type Env,
  AccessChangesModule,
  ACCESS_CHANGE_EVENTS,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
} from '@themis/core';
import { PolicySetsModule } from '@themis/policy-sets';

// Policy sets and their versions, and the platform's OPA bundle (CLAUDE.md).
// Validation, the /v1 prefix and problem details: configureHttpApp
// (server.ts).
@Module({
  imports: [
    themisConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database, RabbitMQ, Pistis and
    // Polis.
    HealthModule.forRoot({
      service: 'themis',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
      ],
    }),
    // The outbox and the relay: every event in ../contracts/themis.asyncapi.yaml
    // goes to themis.events.
    EventsModule.forRoot({
      service: 'themis',
      publish: [...THEMIS_PUBLISHED_EVENTS, TENANT_PURGE_COMPLETED],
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
    TenantPurgeModule.forRoot({
      // A policy set's versions carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
      references: [
        {
          child: 'policy_set_versions',
          childColumns: ['policy_set_id'],
          parent: 'policy_sets',
          parentColumns: ['id'],
        },
      ],
    }),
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
    // Rate limits (docs/api.md), counted in Themis's database so every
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
    ThemisEventsModule,
    PolicySetsModule,
    BundlesModule,
  ],
})
export class AppModule {}
