import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  kerykesConfigModule,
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
} from '@kerykes/core';
import { MembershipsModule } from '@kerykes/memberships';
import { NotificationsModule } from '@kerykes/notifications';

/** Polis's membership events: Kerykes's copy of who belongs where, and "you were added". */
export const POLIS_SUBSCRIPTIONS = [
  'membership.granted',
  'membership.role-changed',
  'membership.revoked',
  'project-membership.granted',
  'project-membership.role-changed',
  'project-membership.revoked',
  'person-invitation.created',
  'person-invitation.accepted',
  'person-invitation.expired',
  'person-account.deleted',
  'organization.deletion-requested',
  'organization-export.ready',
  'organization-export.failed',
] as const;

/** Hephaestus's events that need people (docs/notifications.md, Notifications). */
export const HEPHAESTUS_SUBSCRIPTIONS = [
  'task.awaiting-review',
  'task.failed',
  'task.succeeded',
  'task.paused',
  'council-plan.proposed',
] as const;

/** Pylon's budget events that need people (docs/pylon.md, Events). */
export const PYLON_SUBSCRIPTIONS = ['budget.threshold-reached'] as const;

/** Ergon's events that need people: work assigned, work waiting for review. */
export const ERGON_SUBSCRIPTIONS = [
  'work-assignment.changed',
  'work-item.status-changed',
] as const;

/** Kairos's events that need people: a workflow waiting for an approval (docs/workflows.md). */
export const KAIROS_SUBSCRIPTIONS = [
  'workflow-run.approval-requested',
] as const;

/** Episteme's events that need people: a resource's review due, a resource expired, its indexing failed. */
export const EPISTEME_SUBSCRIPTIONS = [
  'knowledge-resource.review-due',
  'knowledge-resource.expired',
  'knowledge-version.indexing-failed',
] as const;

/** Initium's events that need people: a plan application that stopped (docs/archeion.md). */
export const INITIUM_SUBSCRIPTIONS = ['plan-application.stopped'] as const;

/** Archeion's events that need people: a template or starter kit offered by another organization (docs/archeion.md, Sharing between organizations). */
export const ARCHEION_SUBSCRIPTIONS = ['catalog-share.offered'] as const;

/** Kriterion's events that need people: an agent version doing clearly worse than the one before (docs/outcomes.md). */
export const KRITERION_SUBSCRIPTIONS = [
  'agent-version.regression-detected',
] as const;

/** Agora's events that need people: a skill candidate evaluated, waiting for review (docs/skill-evolution.md). */
export const AGORA_SUBSCRIPTIONS = [
  'skill-candidate.evaluated',
  'skill-signal.declined',
] as const;

/** Synaxis's events that need people: a meeting's notes bot that failed (docs/synaxis.md). */
export const SYNAXIS_SUBSCRIPTIONS = ['bot.failed'] as const;

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  references: [
    {
      child: 'email_deliveries',
      childColumns: ['notification_id'],
      parent: 'notifications',
      parentColumns: ['id'],
    },
    {
      child: 'push_deliveries',
      childColumns: ['notification_id'],
      parent: 'notifications',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    kerykesConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'kerykes',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        serviceCheck('ergon', config.get('ERGON_URL', { infer: true })),
      ],
    }),
    // Consumes Polis's, Hephaestus's, Pylon's, Ergon's, Kairos's and
    // Episteme's, Initium's, Archeion's and Kriterion's events (kerykes.<producer>-events: inbox, retries,
    // dead-lettering). Kerykes publishes nothing yet.
    EventsModule.forRoot({
      service: 'kerykes',
      publish: [TENANT_PURGE_COMPLETED, ...TENANT_EXPORT_EVENTS],
      subscribe: {
        polis: [
          ...new Set([
            ...POLIS_SUBSCRIPTIONS,
            ...ACCESS_CHANGE_EVENTS,
            ...TENANT_PURGE_SUBSCRIPTIONS,
            ...TENANT_EXPORT_SUBSCRIPTIONS,
          ]),
        ],
        hephaestus: HEPHAESTUS_SUBSCRIPTIONS,
        pylon: PYLON_SUBSCRIPTIONS,
        ergon: ERGON_SUBSCRIPTIONS,
        kairos: KAIROS_SUBSCRIPTIONS,
        episteme: EPISTEME_SUBSCRIPTIONS,
        initium: INITIUM_SUBSCRIPTIONS,
        archeion: ARCHEION_SUBSCRIPTIONS,
        kriterion: KRITERION_SUBSCRIPTIONS,
        agora: AGORA_SUBSCRIPTIONS,
        synaxis: SYNAXIS_SUBSCRIPTIONS,
        // Erased accounts: their notifications and preferences go.
        pistis: ['user.deleted'],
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
    // Rate limits (docs/api.md), counted in Kerykes's database so every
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
    MembershipsModule,
    NotificationsModule,
  ],
})
export class AppModule {}
