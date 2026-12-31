import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  ErasureLedgerModule,
  HealthModule,
  POLIS_PUBLISHED_EVENTS,
  polisConfigModule,
  PolisEventsModule,
  serviceCheck,
  type Env,
  AccessChangesModule,
  TENANT_EXPORT_EVENTS,
  TENANT_PURGE_COMPLETED,
} from '@polis/core';
import { DepartmentsModule } from '@polis/departments';
import { MembershipsModule } from '@polis/memberships';
import { PersonsModule } from '@polis/persons';
import { AgentPlacementsModule } from '@polis/agent-placements';
import { TeamsModule } from '@polis/teams';
import { OrganizationsModule } from '@polis/organizations';
import { ProjectMembershipsModule } from '@polis/project-memberships';
import { ProjectsModule } from '@polis/projects';
import { USER_EVENTS, UsersModule } from '@polis/users';

/** Pistis's events Polis keeps a copy from: every user event. */
export const PISTIS_SUBSCRIPTIONS = USER_EVENTS;

/**
 * The services that purge a deleted organization's data and say so with
 * `tenant-purge.completed` (docs/deletion.md); Polis waits for those in
 * `ORGANIZATION_PURGING_SERVICES`.
 */
export const PURGING_SERVICES = [
  'agora',
  'archeion',
  'episteme',
  'ergon',
  'hephaestus',
  'initium',
  'kairos',
  'kerykes',
  'kriterion',
  'loculus',
  'mnemon',
  'pistis',
  'proxenos',
  'pylon',
  'seshat',
  'synaxis',
  'themis',
] as const;

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
@Module({
  imports: [
    polisConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'polis',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
      ],
    }),
    // Outbox and relay: events are published to polis.events on RabbitMQ.
    EventsModule.forRoot({
      service: 'polis',
      publish: POLIS_PUBLISHED_EVENTS,
      // Through the inbox (deduplicated), from polis.pistis-events.
      subscribe: {
        // Every service's purges (docs/deletion.md) and export parts
        // (docs/export.md), recorded through EVENT_RECEIVED.
        pistis: [
          ...PISTIS_SUBSCRIPTIONS,
          TENANT_PURGE_COMPLETED,
          ...TENANT_EXPORT_EVENTS,
        ],
        ...Object.fromEntries(
          PURGING_SERVICES.filter((service) => service !== 'pistis').map(
            (service) => [
              service,
              [TENANT_PURGE_COMPLETED, ...TENANT_EXPORT_EVENTS],
            ],
          ),
        ),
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
    // The erasure ledger (docs/backups.md, Deletions): organizations' and projects'
    // deletions (and their requests and cancellations),
    // written outside the database, in the erasing transaction.
    ErasureLedgerModule.forRootAsync({
      events: [
        'organization.deletion-requested',
        'organization.deletion-cancelled',
        'organization.deleted',
        'project.deleted',
      ],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        ERASURE_LEDGER_ENDPOINT: config.get('ERASURE_LEDGER_ENDPOINT', {
          infer: true,
        }),
        ERASURE_LEDGER_BUCKET: config.get('ERASURE_LEDGER_BUCKET', {
          infer: true,
        }),
        ERASURE_LEDGER_PREFIX: config.get('ERASURE_LEDGER_PREFIX', {
          infer: true,
        }),
        ERASURE_LEDGER_REGION: config.get('ERASURE_LEDGER_REGION', {
          infer: true,
        }),
        ERASURE_LEDGER_ACCESS_KEY_ID: config.get(
          'ERASURE_LEDGER_ACCESS_KEY_ID',
          { infer: true },
        ),
        ERASURE_LEDGER_SECRET_ACCESS_KEY: config.get(
          'ERASURE_LEDGER_SECRET_ACCESS_KEY',
          { infer: true },
        ),
      }),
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
    // Rate limits (docs/api.md), counted in Polis's database so every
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
    PolisEventsModule,
    OrganizationsModule,
    DepartmentsModule,
    ProjectsModule,
    MembershipsModule,
    ProjectMembershipsModule,
    UsersModule,
    PersonsModule,
    TeamsModule,
    AgentPlacementsModule,
  ],
})
export class AppModule {}
