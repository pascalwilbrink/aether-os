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
  TenantExportModule,
  TENANT_EXPORT_EVENTS,
  TENANT_EXPORT_SUBSCRIPTIONS,
  organizationFilesFromEnv,
  type TenantExportOptions,
  type TenantPurgeOptions,
} from '@themis/core';
import { PolicySetsModule } from '@themis/policy-sets';

// Policy sets and their versions, and the platform's OPA bundle (CLAUDE.md).
// Validation, the /v1 prefix and problem details: configureHttpApp
// (server.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  // A policy set's versions carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
  references: [
    {
      child: 'policy_set_versions',
      childColumns: ['policy_set_id'],
      parent: 'policy_sets',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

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
      publish: [
        ...THEMIS_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      // Polis's access changes, through the inbox (AccessChangesModule).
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
