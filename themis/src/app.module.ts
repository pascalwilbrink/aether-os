import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  DatabaseModule,
  EventsModule,
  HealthModule,
  serviceCheck,
  themisConfigModule,
  type Env,
} from '@themis/core';

// A scaffold (CLAUDE.md): configuration, the database, events, tokens and
// health, and no API yet. Validation, the /v1 prefix and problem details:
// configureHttpApp (server.ts).
@Module({
  imports: [
    themisConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database, RabbitMQ and Pistis.
    HealthModule.forRoot({
      service: 'themis',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('pistis', config.get('PISTIS_ISSUER', { infer: true })),
      ],
    }),
    // The outbox and the relay; Themis publishes nothing yet (themis.events
    // will carry policy-set-version.published, ../docs/events.md).
    EventsModule.forRoot({
      service: 'themis',
      publish: [],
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
  ],
})
export class AppModule {}
