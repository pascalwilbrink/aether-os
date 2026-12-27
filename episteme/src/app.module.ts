import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EPISTEME_PUBLISHED_EVENTS,
  EventsModule,
  epistemeConfigModule,
  EpistemeEventsModule,
  HealthModule,
  serviceCheck,
  type Env,
  AccessChangesModule,
  ACCESS_CHANGE_EVENTS,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  TenantPurgeModule,
} from '@episteme/core';
import { KnowledgeModule } from '@episteme/knowledge';

/** Polis's persons, who can be stewards. */
export const POLIS_SUBSCRIPTIONS = [
  'person.created',
  'person.updated',
  'person.deleted',
] as const;

/** Seshat's answers for published versions (their indexing). */
export const SESHAT_SUBSCRIPTIONS = [
  'knowledge-indexing.completed',
  'knowledge-indexing.failed',
] as const;

// Validation, the /v1 prefix and problem details: configureHttpApp (main.ts).
@Module({
  imports: [
    epistemeConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database and RabbitMQ, and what it calls.
    HealthModule.forRoot({
      service: 'episteme',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
      ],
    }),
    // Publishes its events to episteme.events through the outbox; consumes
    // Polis's persons (episteme.polis-events) and Seshat's indexing answers
    // (episteme.seshat-events): inbox, retries, dead-lettering.
    EventsModule.forRoot({
      service: 'episteme',
      publish: [...EPISTEME_PUBLISHED_EVENTS, TENANT_PURGE_COMPLETED],
      subscribe: {
        polis: [
          ...new Set([
            ...POLIS_SUBSCRIPTIONS,
            ...ACCESS_CHANGE_EVENTS,
            ...TENANT_PURGE_SUBSCRIPTIONS,
          ]),
        ],
        seshat: SESHAT_SUBSCRIPTIONS,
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
    TenantPurgeModule.forRoot({
      // A resource's versions, reviews, files, links and record carry only its ID, so a project's purge (docs/deletion.md) finds them through it.
      references: [
        {
          child: 'knowledge_versions',
          childColumns: ['resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
        {
          child: 'knowledge_reviews',
          childColumns: ['resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
        {
          child: 'knowledge_attachments',
          childColumns: ['resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
        {
          child: 'knowledge_audit',
          childColumns: ['resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
        {
          child: 'knowledge_relationships',
          childColumns: ['from_resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
        {
          child: 'knowledge_relationships',
          childColumns: ['to_resource_id'],
          parent: 'knowledge_resources',
          parentColumns: ['id'],
        },
      ],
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
    // Rate limits (docs/api.md), counted in Episteme's database so every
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
    EpistemeEventsModule,
    KnowledgeModule,
  ],
})
export class AppModule {}
