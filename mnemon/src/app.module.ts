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
  TenantExportModule,
  TENANT_EXPORT_EVENTS,
  TENANT_EXPORT_SUBSCRIPTIONS,
  organizationFilesFromEnv,
  type TenantExportOptions,
  type TenantPurgeOptions,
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
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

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
      publish: [TENANT_PURGE_COMPLETED, ...TENANT_EXPORT_EVENTS],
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
    TenantPurgeModule.forRoot(TENANT_ROWS),
    // Its part of an organization's export (docs/export.md): the same rows,
    // without secrets, kept in Loculus with its own token.
    TenantExportModule.forRoot({
      options: { ...TENANT_ROWS, exportExclude: EXPORT_EXCLUDE },
      inject: [ConfigService],
      files: (config: ConfigService) =>
        organizationFilesFromEnv((name) => config.get<string>(name)),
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
