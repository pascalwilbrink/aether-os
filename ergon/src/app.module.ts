import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  ERGON_COMMAND_TYPES,
  ERGON_PUBLISHED_EVENTS,
  ergonConfigModule,
  ErgonEventsModule,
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
} from '@ergon/core';
import { WorkItemsModule } from '@ergon/work-items';

/** Polis's persons, whom work can be assigned to. */
export const POLIS_SUBSCRIPTIONS = [
  'person.created',
  'person.updated',
  'person.deleted',
  'team.archived',
] as const;

/** Agora's agents and councils, which work can be assigned to. */
export const AGORA_SUBSCRIPTIONS = [
  'agent.created',
  'agent.archived',
  'council.created',
  'council.archived',
] as const;

/**
 * Hephaestus's tasks, which Ergon follows for the work items they're done
 * for, and their artifacts, which become the work's outputs.
 */
export const HEPHAESTUS_SUBSCRIPTIONS = [
  'task.created',
  'task.status-changed',
  'task.succeeded',
  'task.failed',
  'task.cancelled',
  'artifact.created',
  'artifact.status-changed',
] as const;

/** Pull requests on connected repositories, whose state Ergon keeps on linked artifacts. */
export const PROXENOS_SUBSCRIPTIONS = ['git.pull-request.updated'] as const;

/** Kairos's workflow runs started for work items: executions of that work. */
export const KAIROS_SUBSCRIPTIONS = [
  'workflow-run.started',
  'workflow-run.ended',
] as const;

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  // A work item's parts carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
  references: [
    {
      child: 'work_activity',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_artifact_links',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_assignments',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_comments',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_comment_revisions',
      childColumns: ['comment_id'],
      parent: 'work_comments',
      parentColumns: ['id'],
    },
    {
      child: 'work_dependencies',
      childColumns: ['from_work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_dependencies',
      childColumns: ['to_work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_executions',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
    {
      child: 'work_handoffs',
      childColumns: ['work_item_id'],
      parent: 'work_items',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    ergonConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'ergon',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
      ],
    }),
    // Consumes Polis's persons, Agora's agents, Hephaestus's tasks and
    // Proxenos's pull requests (ergon.<source>-events:
    // inbox, retries, dead-lettering); publishes its own events to
    // ergon.events through the outbox.
    EventsModule.forRoot({
      service: 'ergon',
      publish: [
        ...ERGON_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      // work-item.create from platform services (ergon.commands).
      commands: ERGON_COMMAND_TYPES,
      subscribe: {
        polis: [
          ...new Set([
            ...POLIS_SUBSCRIPTIONS,
            ...ACCESS_CHANGE_EVENTS,
            ...TENANT_PURGE_SUBSCRIPTIONS,
            ...TENANT_EXPORT_SUBSCRIPTIONS,
          ]),
        ],
        agora: AGORA_SUBSCRIPTIONS,
        hephaestus: HEPHAESTUS_SUBSCRIPTIONS,
        proxenos: PROXENOS_SUBSCRIPTIONS,
        kairos: KAIROS_SUBSCRIPTIONS,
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
    // Rate limits (docs/api.md), counted in Ergon's database so every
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
    ErgonEventsModule,
    WorkItemsModule,
  ],
})
export class AppModule {}
