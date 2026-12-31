import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuthModule,
  RateLimitModule,
  DatabaseModule,
  EventsModule,
  ErasureLedgerModule,
  HealthModule,
  PISTIS_PUBLISHED_EVENTS,
  pistisConfigModule,
  PistisEventsModule,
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
  LoculusOrganizationFiles,
  UnconfiguredOrganizationFiles,
  type TenantExportOptions,
  type TenantPurgeOptions,
} from '@pistis/core';
import {
  OidcModule,
  publicKeys,
  SIGNING_KEYS,
  SignedServiceTokens,
  TokenSigner,
  type SigningKeys,
} from '@pistis/oidc';
import { ServiceAccountsModule } from '@pistis/service-accounts';
import { UsersModule } from '@pistis/users';

// Validation, the /v1 prefix and problem details: configurePistisApp (main.ts).
/**
 * Which rows are an organization's and a project's: what the purge deletes
 * (docs/deletion.md) and the export reads (docs/export.md).
 */
const TENANT_ROWS: TenantPurgeOptions = {};

/** What the export leaves out beside columns named like secrets (docs/export.md). */
const EXPORT_EXCLUDE: TenantExportOptions['exportExclude'] = [];

@Module({
  imports: [
    pistisConfigModule(),
    DatabaseModule,
    // /health and /health/live (Krepis): the database, and what it calls.
    HealthModule.forRoot({
      service: 'pistis',
      inject: [ConfigService],
      checks: (config: ConfigService<Env, true>) => [
        serviceCheck('polis', config.get('POLIS_URL', { infer: true })),
      ],
    }),
    // Outbox and relay: events are published to pistis.events on RabbitMQ.
    EventsModule.forRoot({
      service: 'pistis',
      publish: [
        ...PISTIS_PUBLISHED_EVENTS,
        TENANT_PURGE_COMPLETED,
        ...TENANT_EXPORT_EVENTS,
      ],
      // Polis's access changes, through the inbox (AccessChangesModule).
      subscribe: {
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
    PistisEventsModule,
    // The erasure ledger (docs/backups.md, Deletions): erased accounts
    // written outside the database, in the erasing transaction.
    ErasureLedgerModule.forRootAsync({
      events: ['user.deleted'],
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
    UsersModule,
    ServiceAccountsModule,
    OidcModule,
    // Deleting what it keeps of an organization or project Polis deleted
    // (docs/deletion.md), then telling Polis.
    TenantPurgeModule.forRoot(TENANT_ROWS),
    // Its part of an organization's export (docs/export.md): the same rows,
    // without secrets, kept in Loculus with its own token.
    TenantExportModule.forRoot({
      options: { ...TENANT_ROWS, exportExclude: EXPORT_EXCLUDE },
      // Pistis signs its own token for Loculus (files:manage).
      imports: [OidcModule],
      inject: [ConfigService, TokenSigner],
      files: (config: ConfigService<Env, true>, signer: TokenSigner) => {
        const url = config.get('LOCULUS_URL', { infer: true });
        return url
          ? new LoculusOrganizationFiles(
              url,
              new SignedServiceTokens(signer, 'files:manage'),
            )
          : new UnconfiguredOrganizationFiles();
      },
    }),
    // Refusing tokens issued before Polis revoked or changed the principal's
    // access (docs/identity.md, Revocation).
    AccessChangesModule.forRoot(),
    // Pistis's API takes Pistis's tokens, checked against its own keys.
    AuthModule.forRootAsync({
      imports: [OidcModule],
      inject: [ConfigService, SIGNING_KEYS],
      useFactory: (config: ConfigService<Env, true>, keys: SigningKeys) => ({
        issuer: config.get('PISTIS_ISSUER', { infer: true }),
        jwks: publicKeys(keys),
      }),
    }),
    // The store Pistis's rate limits count in (`RateLimits`), in Pistis's
    // database so every instance shares them; no route has a rule of its
    // own and there's no default (configurePistisApp sets `trust proxy`).
    RateLimitModule.forRoot({ store: 'postgres' }),
  ],
})
export class AppModule {}
