import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

import { FakeUpstream, upstream } from './fake-upstream.js';

// Every test app connects to the run's Postgres container.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
// Tests run the relay themselves (OutboxRelay.relayBatch).
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
process.env.NODE_ENV = 'test';
// The lowest allowed scrypt cost: real hashes, quickly.
process.env.PASSWORD_SCRYPT_COST = '14';
// Never called: test apps replace PolisDirectory (test/fake-polis-directory.ts).
process.env.POLIS_URL = 'http://polis.invalid';
process.env.PISTIS_ISSUER = 'http://127.0.0.1/oidc';
// An external OpenID Connect provider to sign in with (test/fake-upstream.ts).
await upstream.start();
process.env.PISTIS_UPSTREAM_PROVIDERS = JSON.stringify([
  {
    id: 'acme',
    name: 'Acme',
    issuer: upstream.issuer,
    clientId: FakeUpstream.CLIENT_ID,
    clientSecret: FakeUpstream.CLIENT_SECRET,
    acrValues: 'http://schemas.openid.net/pape/policies/2007/06/multi-factor',
  },
  // The same provider, its second factors left to Pistis (docs/mfa.md).
  {
    id: 'acme-strict',
    name: 'Acme (strict)',
    issuer: upstream.issuer,
    clientId: FakeUpstream.CLIENT_ID,
    clientSecret: FakeUpstream.CLIENT_SECRET,
    secondFactor: 'pistis',
  },
]);
// Iris, the Android app (native), and Hephaestus as a platform service
// (client credentials).
process.env.PISTIS_CLIENTS = JSON.stringify([
  {
    client_id: 'aether-android',
    application_type: 'native',
    redirect_uris: [
      'dev.aetheros.app:/oauth/callback',
      'https://app.example.org/app/oauth/callback',
    ],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  {
    client_id: 'iris',
    redirect_uris: ['http://localhost:3000/auth/callback'],
    post_logout_redirect_uris: ['http://localhost:3000/'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  // Keramos, the command line: native, any loopback port.
  {
    client_id: 'keramos',
    application_type: 'native',
    redirect_uris: ['http://127.0.0.1/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  {
    client_id: 'hephaestus',
    client_secret: 'hephaestus-test-secret',
    grant_types: [
      'client_credentials',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    redirect_uris: [],
    response_types: [],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read'],
    token_exchange: ['task-token', 'session-token'],
  },
  {
    client_id: 'kairos',
    client_secret: 'kairos-test-secret',
    grant_types: [
      'client_credentials',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    redirect_uris: [],
    response_types: [],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read'],
    token_exchange: ['automation-token'],
  },
]);
initializeTransactions();
