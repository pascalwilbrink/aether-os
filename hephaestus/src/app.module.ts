import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  HEPHAESTUS_COMMAND_TYPES,
  HEPHAESTUS_PUBLISHED_EVENTS,
  hephaestusConfigModule,
  HephaestusEventsModule,
  httpCheck,
  openBaoCheck,
  checkIf,
  serviceCheck,
  type Env,
  AccessChangesModule,
  RateLimitModule,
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
} from '@hephaestus/core';
import { AgentsModule } from '@hephaestus/agents';
import { CouncilsModule } from '@hephaestus/councils';
import { TenancyModule } from '@hephaestus/tenancy';
import { ArtifactsModule } from '@hephaestus/artifacts';
import { RunnerModule } from '@hephaestus/runner';
import { SessionsModule } from '@hephaestus/sessions';
import { TasksModule } from '@hephaestus/tasks';
import { TemplatesModule } from '@hephaestus/templates';
import { SkillsModule } from '@hephaestus/skills';
import { ToolsModule } from '@hephaestus/tools';
import { WorkspacesModule } from '@hephaestus/workspaces';

/** The Polis events Hephaestus keeps organization and project status from. */
export const POLIS_SUBSCRIPTIONS = [
  'organization.created',
  'organization.suspended',
  'organization.reactivated',
  'organization.deletion-requested',
  'organization.deletion-cancelled',
  'project.created',
  'project.archived',
] as const;

/**
 * Agora's events: Hephaestus's copy of agents and their published versions
 * (libs/agents), which tasks pin and the runner runs, and of skills and
 * their versions (libs/skills), which runs read.
 */
export const AGORA_SUBSCRIPTIONS = [
  'agent.created',
  'agent.archived',
  'agent-version.published',
  'agent-version.deprecated',
  'agent-version.trial-opened',
  'agent-version.trial-closed',
  'skill.created',
  'skill-version.published',
  'skill.archived',
  'skill-candidate.trial-opened',
  'council.created',
  'council.archived',
  'council-version.published',
  'council-version.deprecated',
] as const;

/** Proxenos's events Hephaestus handles (docs/git.md). */
export const PROXENOS_SUBSCRIPTIONS = ['git.pull-request.updated'] as const;

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  // Its copy of Polis's organizations is keyed by the organization.
  tableColumns: [
    { table: 'organization_states', column: 'id', tenant: 'organization' },
    { table: 'project_states', column: 'id', tenant: 'project' },
  ],
  references: [
    {
      child: 'execution_knowledge',
      childColumns: ['execution_id'],
      parent: 'executions',
      parentColumns: ['id'],
    },
    {
      child: 'routine_runs',
      childColumns: ['execution_id'],
      parent: 'executions',
      parentColumns: ['id'],
    },
    {
      child: 'task_template_versions',
      childColumns: ['template_id'],
      parent: 'task_templates',
      parentColumns: ['id'],
    },
    {
      child: 'execution_events',
      childColumns: ['execution_id'],
      parent: 'executions',
      parentColumns: ['id'],
    },
    {
      child: 'session_messages',
      childColumns: ['session_id'],
      parent: 'sessions',
      parentColumns: ['id'],
    },
    {
      child: 'deliberation_rounds',
      childColumns: ['session_id'],
      parent: 'sessions',
      parentColumns: ['id'],
    },
    {
      child: 'council_plans',
      childColumns: ['session_id'],
      parent: 'sessions',
      parentColumns: ['id'],
    },
    {
      child: 'session_syntheses',
      childColumns: ['session_id'],
      parent: 'sessions',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

/**
 * Kept against the name rule: a tool server's credential is in OpenBao;
 * these say only that there is one, its hint and who set it when.
 */
const EXPORT_INCLUDE: TenantExportOptions['exportInclude'] = [
  { table: 'tool_servers', column: 'credential_hint' },
  { table: 'tool_servers', column: 'credential_updated_by' },
  { table: 'tool_servers', column: 'credential_updated_at' },
];

@Module({
  imports: [
    hephaestusConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'hephaestus',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        serviceCheck('pylon', config.get('PYLON_URL', { infer: true })),
        ...checkIf(config.get('PROXENOS_URL', { infer: true }), (url) =>
          serviceCheck('proxenos', url),
        ),
        ...checkIf(config.get('LOCULUS_URL', { infer: true }), (url) =>
          serviceCheck('loculus', url),
        ),
        ...checkIf(config.get('SESHAT_URL', { infer: true }), (url) =>
          serviceCheck('seshat', url),
        ),
        ...checkIf(config.get('OPENBAO_ADDR', { infer: true }), (url) =>
          openBaoCheck(url),
        ),
        // OPA, with policy checks on (docs/policies.md): while it's down
        // every agent run is denied (and retried), as Docker's absence only
        // holds up sandboxed ones; not required, like Docker.
        ...checkIf(
          config.get('POLICY_DRIVER', { infer: true }) === 'opa'
            ? config.get('OPA_URL', { infer: true })
            : undefined,
          (url) =>
            httpCheck('opa', new URL('/health', url), { required: false }),
        ),
      ],
    }),
    // Consumes Polis's, Proxenos's, Agora's and Pistis's events from
    // hephaestus.<producer>-events (inbox, retries, dead-lettering), and publishes Hephaestus's own (task events) to
    // hephaestus.events through the outbox.
    EventsModule.forRoot({
      service: 'hephaestus',
      publish: [
        ...HEPHAESTUS_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      subscribe: {
        polis: [
          ...new Set([
            ...POLIS_SUBSCRIPTIONS,
            ...ACCESS_CHANGE_EVENTS,
            ...TENANT_PURGE_SUBSCRIPTIONS,
            ...TENANT_EXPORT_SUBSCRIPTIONS,
          ]),
        ],
        proxenos: PROXENOS_SUBSCRIPTIONS,
        agora: AGORA_SUBSCRIPTIONS,
        // An erased account's ratings of tasks lose who gave them (docs/outcomes.md).
        pistis: ['user.deleted'],
      },
      // task.create from Kairos (docs/events.md, Commands).
      commands: HEPHAESTUS_COMMAND_TYPES,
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
      options: {
        ...TENANT_ROWS,
        exportExclude: EXPORT_EXCLUDE,
        exportInclude: EXPORT_INCLUDE,
      },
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
    // Rate limits (docs/api.md), counted in Hephaestus's database so every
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
    HephaestusEventsModule,
    TenancyModule,
    AgentsModule,
    CouncilsModule,
    WorkspacesModule,
    TasksModule,
    ArtifactsModule,
    TemplatesModule,
    ToolsModule,
    SkillsModule,
    RunnerModule,
    SessionsModule,
  ],
})
export class AppModule {}
