import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { BundlesModule } from '@themis/bundles';
import {
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  serviceCheck,
  THEMIS_PUBLISHED_EVENTS,
  ThemisEventsModule,
  themisConfigModule,
  type Env,
} from '@themis/core';
import { PolicySetsModule } from '@themis/policy-sets';

// Policy sets and their versions, and the platform's OPA bundle (CLAUDE.md).
// Validation, the /v1 prefix and problem details: configureHttpApp
// (server.ts).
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
      publish: THEMIS_PUBLISHED_EVENTS,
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
    // Pistis tokens on every request, and the permission table (Krepis).
    AuthModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        issuer: config.get('PISTIS_ISSUER', { infer: true }),
        jwks: config.get('PISTIS_JWKS', { infer: true }),
      }),
    }),
    ThemisEventsModule,
    PolicySetsModule,
    BundlesModule,
  ],
})
export class AppModule {}
