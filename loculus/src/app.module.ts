import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AccessChangesModule,
  ACCESS_CHANGE_EVENTS,
  AuthModule,
  EventsModule,
  RateLimitModule,
  DatabaseModule,
  HealthModule,
  loculusConfigModule,
  serviceCheck,
  type Env,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
  TenantExportModule,
  TENANT_EXPORT_EVENTS,
  TENANT_EXPORT_SUBSCRIPTIONS,
  type TenantExportOptions,
  type TenantPurgeOptions,
} from '@loculus/core';
import {
  FilesModule,
  FilesService,
  LocalOrganizationFiles,
} from '@loculus/files';

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    loculusConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database, RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'loculus',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
      ],
    }),
    // Consumes Polis's access changes (loculus.polis-events: inbox, retries,
    // dead-lettering). Loculus publishes nothing yet.
    EventsModule.forRoot({
      service: 'loculus',
      publish: [TENANT_PURGE_COMPLETED, ...TENANT_EXPORT_EVENTS],
      subscribe: {
        polis: [
          ...ACCESS_CHANGE_EVENTS,
          ...TENANT_PURGE_SUBSCRIPTIONS,
          ...TENANT_EXPORT_SUBSCRIPTIONS,
        ],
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
    TenantPurgeModule.forRoot(TENANT_ROWS),
    // Its part of an organization's export (docs/export.md): the same rows,
    // without secrets, kept in Loculus with its own token.
    TenantExportModule.forRoot({
      options: { ...TENANT_ROWS, exportExclude: EXPORT_EXCLUDE },
      // Loculus keeps its own part among the organization's files.
      imports: [FilesModule],
      inject: [FilesService],
      files: (files: FilesService) => new LocalOrganizationFiles(files),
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
    // Rate limits (docs/api.md), counted in Loculus's database so every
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
    FilesModule,
  ],
})
export class AppModule {}
