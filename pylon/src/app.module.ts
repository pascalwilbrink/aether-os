import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AgentsModule } from '@pylon/agents';
import { CatalogModule } from '@pylon/catalog';
import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  openBaoCheck,
  checkIf,
  httpCheck,
  PYLON_PUBLISHED_EVENTS,
  pylonConfigModule,
  PylonEventsModule,
  serviceCheck,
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
} from '@pylon/core';
import { GatewayModule } from '@pylon/gateway';
import { KeysModule } from '@pylon/keys';
import { UsageModule } from '@pylon/usage';

/** Agora's events: Pylon's copy of agents (libs/agents), for their keys and budgets. */
export const AGORA_SUBSCRIPTIONS = [
  'agent.created',
  'agent.archived',
  'agent-version.published',
  'agent-version.trial-opened',
] as const;

// Validation, the /v1 prefix, problem details and the body limit:
// configurePylonApp (server.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    pylonConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'pylon',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        ...checkIf(config.get('OPENBAO_ADDR', { infer: true }), (url) =>
          openBaoCheck(url, { required: true }),
        ),
        // OPA, with model policy on: while it's down every model call is
        // refused (503), but Pylon still serves keys, budgets and usage.
        ...checkIf(
          config.get('POLICY_DRIVER', { infer: true }) === 'opa'
            ? config.get('OPA_URL', { infer: true })
            : undefined,
          (url) =>
            httpCheck('opa', new URL('/health', url), { required: false }),
        ),
      ],
    }),
    // Publishes Pylon's events to pylon.events through the outbox, and
    // consumes Agora's.
    EventsModule.forRoot({
      service: 'pylon',
      publish: [
        ...PYLON_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      subscribe: {
        agora: AGORA_SUBSCRIPTIONS,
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
    // Rate limits (docs/api.md), counted in Pylon's database so every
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
    PylonEventsModule,
    AgentsModule,
    CatalogModule,
    KeysModule,
    UsageModule,
    GatewayModule,
  ],
})
export class AppModule {}
