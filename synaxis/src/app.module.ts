import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AccessChangesModule,
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  synaxisConfigModule,
  RateLimitModule,
  serviceCheck,
  type Env,
  ACCESS_CHANGE_EVENTS,
  SYNAXIS_PUBLISHED_EVENTS,
  SynaxisEventsModule,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
  TenantExportModule,
  TENANT_EXPORT_EVENTS,
  TENANT_EXPORT_SUBSCRIPTIONS,
  organizationFilesFromEnv,
  type TenantExportOptions,
  type TenantPurgeOptions,
  PROXENOS_SUBSCRIPTIONS,
  HEPHAESTUS_SUBSCRIPTIONS,
} from '@synaxis/core';
import { BotsModule } from '@synaxis/bots';
import { MediaModule } from '@synaxis/media';
import { MeetingsModule } from '@synaxis/meetings';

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
    synaxisConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, Pistis and Polis.
    HealthModule.forRoot({
      service: 'synaxis',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        ...(config.get('PROXENOS_URL', { infer: true })
          ? [
              serviceCheck(
                'proxenos',
                config.get('PROXENOS_URL', { infer: true })!,
              ),
            ]
          : []),
        ...(config.get('HEPHAESTUS_URL', { infer: true })
          ? [
              serviceCheck(
                'hephaestus',
                config.get('HEPHAESTUS_URL', { infer: true })!,
              ),
            ]
          : []),
        ...(config.get('LOCULUS_URL', { infer: true })
          ? [
              serviceCheck(
                'loculus',
                config.get('LOCULUS_URL', { infer: true })!,
              ),
            ]
          : []),
      ],
    }),
    // Its own events to synaxis.events through the outbox; Polis's access
    // changes and deletions through the inbox.
    EventsModule.forRoot({
      service: 'synaxis',
      publish: [
        ...SYNAXIS_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      subscribe: {
        polis: [
          ...new Set([
            ...ACCESS_CHANGE_EVENTS,
            ...TENANT_PURGE_SUBSCRIPTIONS,
            ...TENANT_EXPORT_SUBSCRIPTIONS,
          ]),
        ],
        // Recall.ai's bots, through Proxenos.
        proxenos: [...PROXENOS_SUBSCRIPTIONS],
        // Meetings' sessions ending (idle) in Hephaestus.
        hephaestus: [...HEPHAESTUS_SUBSCRIPTIONS],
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
    // Participants and channels go with their meeting (cascading keys).
    TenantPurgeModule.forRoot(TENANT_ROWS),
    // Its part of an organization's export (docs/export.md): the same rows,
    // without secrets, kept in Loculus with its own token.
    TenantExportModule.forRoot({
      options: { ...TENANT_ROWS, exportExclude: EXPORT_EXCLUDE },
      inject: [ConfigService],
      files: (config: ConfigService) =>
        organizationFilesFromEnv((name) => config.get<string>(name)),
    }),
    SynaxisEventsModule,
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
    // Rate limits (docs/api.md), counted in Synaxis's database.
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
    MeetingsModule,
    BotsModule,
    MediaModule,
  ],
})
export class AppModule {}
