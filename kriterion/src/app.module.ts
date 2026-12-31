import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  serviceCheck,
  KRITERION_COMMAND_TYPES,
  KRITERION_PUBLISHED_EVENTS,
  KriterionEventsModule,
  kriterionConfigModule,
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
} from '@kriterion/core';
import {
  EvaluationsModule,
  HEPHAESTUS_SUBSCRIPTIONS,
} from '@kriterion/evaluations';
import { EvaluatorsModule } from '@kriterion/evaluators';
import { JudgementsModule } from '@kriterion/judgements';
import { OUTCOME_SUBSCRIPTIONS, OutcomesModule } from '@kriterion/outcomes';
import { SuitesModule } from '@kriterion/suites';

// Evaluators and their versions, judgements through Pylon, offline
// evaluations (suites run against agent versions through Hephaestus) and
// agent outcomes (CLAUDE.md).
// Validation, the /v1 prefix and problem details: configureHttpApp
// (server.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {
  // An evaluation's results carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
  references: [
    {
      child: 'evaluation_results',
      childColumns: ['evaluation_id'],
      parent: 'evaluations',
      parentColumns: ['id'],
    },
  ],
};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    kriterionConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database, RabbitMQ, Pistis,
    // Polis and Pylon.
    HealthModule.forRoot({
      service: 'kriterion',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
        serviceCheck('pylon', config.get('PYLON_URL', { infer: true })),
      ],
    }),
    // The outbox and the relay: every event in ../contracts/kriterion.asyncapi.yaml
    // goes to kriterion.events.
    EventsModule.forRoot({
      service: 'kriterion',
      publish: [
        ...KRITERION_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      // Polis's access changes, through the inbox (AccessChangesModule), and
      // Hephaestus's answers and task events for evaluations, and what
      // agent outcomes are folded from (docs/outcomes.md).
      subscribe: {
        polis: [
          ...ACCESS_CHANGE_EVENTS,
          ...TENANT_PURGE_SUBSCRIPTIONS,
          ...TENANT_EXPORT_SUBSCRIPTIONS,
        ],
        hephaestus: [
          ...new Set([...HEPHAESTUS_SUBSCRIPTIONS, ...OUTCOME_SUBSCRIPTIONS]),
        ],
      },
      // Agora starts comparisons for skill candidates (../docs/skill-evolution.md).
      commands: KRITERION_COMMAND_TYPES,
      // Evaluations create their tasks with `task.create` commands.
      send: { hephaestus: ['task.create', 'task.cancel'] },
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
    // Rate limits (docs/api.md), counted in Kriterion's database so every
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
    KriterionEventsModule,
    EvaluatorsModule,
    JudgementsModule,
    SuitesModule,
    EvaluationsModule,
    OutcomesModule,
  ],
})
export class AppModule {}
