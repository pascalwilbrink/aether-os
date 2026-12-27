import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AccessChangesModule,
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  mnemonConfigModule,
  RateLimitModule,
  serviceCheck,
  type Env,
  TENANT_PURGE_COMPLETED,
  TenantPurgeModule,
} from '@mnemon/core';
import {
  AUDITED_SERVICES,
  AuditModule,
  auditedRoutingKeys,
} from '@mnemon/audit';

/**
 * Every event of every audited service (`'#'`; Pistis's organization events
 * only), each through the inbox: the recorder keeps it (`EVENT_RECEIVED`),
 * and Polis's access changes are among them (`AccessChangesModule`).
 */
const subscribe = Object.fromEntries(
  AUDITED_SERVICES.map((service) => [service, auditedRoutingKeys(service)]),
);

// Validation, the /v1 prefix and problem details: configureHttpApp (server.ts).
@Module({
  imports: [
    mnemonConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and Pistis.
    HealthModule.forRoot({
      service: 'mnemon',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
      ],
    }),
    // Publishes nothing; consumes every audited service's events.
    EventsModule.forRoot({
      service: 'mnemon',
      publish: [TENANT_PURGE_COMPLETED],
      subscribe,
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
    // Rate limits (docs/api.md), counted in Mnemon's database.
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
    AuditModule,
  ],
})
export class AppModule {}
