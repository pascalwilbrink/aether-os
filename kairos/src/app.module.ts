import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  KAIROS_PUBLISHED_EVENTS,
  kairosConfigModule,
  KairosEventsModule,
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
} from '@kairos/core';
import { AutomationsModule, catalogueSubscriptions } from '@kairos/automations';

/** Proxenos's events automations fire on (docs/git.md, Webhooks). */
export const PROXENOS_SUBSCRIPTIONS = [
  'github.issue.opened',
  'github.issue.labeled',
  'github.issue-comment.created',
] as const;

/**
 * Ergon's assignments, which `ergon.work-assigned` automations fire on, and
 * its answers to the commands workflows' work steps send (docs/workflows.md,
 * Acting on work).
 */
export const ERGON_SUBSCRIPTIONS = [
  'work-assignment.changed',
  'work-item.created',
  'work-item.create-rejected',
  'work-item.transition-completed',
  'work-item.transition-rejected',
  'work-item.assign-completed',
  'work-item.assign-rejected',
] as const;

/**
 * Hephaestus's answers to Kairos's `task.create` commands, the task
 * outcomes `hephaestus.task` automations fire on, and those workflow task
 * steps wait for (docs/workflows.md).
 */
export const HEPHAESTUS_SUBSCRIPTIONS = [
  'task.created',
  'task.create-rejected',
  'task.failed',
  'task.succeeded',
  'task.paused',
  'task.cancelled',
] as const;

/**
 * The catalogue's events, which event triggers fire on (docs/automations.md,
 * The platform's events), per service.
 */
const CATALOGUE_SUBSCRIPTIONS = catalogueSubscriptions();

/** A service's own subscriptions and the catalogue's, once each. */
function withCatalogue(service: string, own: readonly string[]): string[] {
  return [...new Set([...own, ...(CATALOGUE_SUBSCRIPTIONS[service] ?? [])])];
}

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
/** Polis's events that put an organization on hold, or take it off (`OrganizationStates`). */
const ORGANIZATION_STATE_EVENTS = [
  'organization.suspended',
  'organization.reactivated',
  'organization.deletion-requested',
  'organization.deletion-cancelled',
];

/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  // Its copy of Polis's organizations' status is keyed by the organization.
  tableColumns: [
    { table: 'organization_states', column: 'id', tenant: 'organization' },
  ],
  // A workflow run's steps carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
  references: [
    {
      child: 'workflow_step_runs',
      childColumns: ['run_id'],
      parent: 'workflow_runs',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    kairosConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'kairos',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        serviceCheck('ergon', config.get('ERGON_URL', { infer: true })),
      ],
    }),
    // Consumes Proxenos's, Ergon's, Hephaestus's, Seshat's, Kriterion's and Agora's
    // events (kairos.<service>-events: inbox, retries, dead-lettering), the
    // catalogue's among them; publishes
    // its own to kairos.events and sends task.create to hephaestus.commands,
    // both through the outbox.
    EventsModule.forRoot({
      service: 'kairos',
      publish: [
        ...KAIROS_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      subscribe: {
        polis: [
          ...ACCESS_CHANGE_EVENTS,
          ...TENANT_PURGE_SUBSCRIPTIONS,
          ...TENANT_EXPORT_SUBSCRIPTIONS,
          ...ORGANIZATION_STATE_EVENTS,
        ],
        proxenos: withCatalogue('proxenos', PROXENOS_SUBSCRIPTIONS),
        ergon: withCatalogue('ergon', ERGON_SUBSCRIPTIONS),
        hephaestus: withCatalogue('hephaestus', HEPHAESTUS_SUBSCRIPTIONS),
        seshat: withCatalogue('seshat', []),
        kriterion: withCatalogue('kriterion', []),
        agora: withCatalogue('agora', []),
        synaxis: withCatalogue('synaxis', []),
      },
      send: {
        hephaestus: ['task.create', 'task.cancel'],
        ergon: ['work-item.create', 'work-item.transition', 'work-item.assign'],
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
    // Rate limits (docs/api.md), counted in Kairos's database so every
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
    KairosEventsModule,
    AutomationsModule,
  ],
})
export class AppModule {}
