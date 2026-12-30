import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

// Every test app connects to the run's Postgres and RabbitMQ containers.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
// Tests run the relay themselves (OutboxRelay.relayBatch).
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
process.env.NODE_ENV = 'test';
// Test apps trust the run's test keys (test/tokens.ts) instead of Pistis.
const { tokens } = await import('./tokens.js');
process.env.PISTIS_ISSUER = tokens.issuer;
process.env.PISTIS_JWKS = JSON.stringify(tokens.jwks);
process.env.PISTIS_CLIENT_SECRET = 'not-used-directory-is-faked';
process.env.POLIS_URL = 'http://polis.invalid';
process.env.ERGON_URL = 'http://ergon.invalid';
// Email "on", through test/fake-email.ts; tests send with EmailDispatcher.tick().
process.env.EMAIL_DRIVER = 'smtp';
process.env.SMTP_URL = 'smtp://smtp.invalid:25';
process.env.EMAIL_POLL_INTERVAL_MS = '0';
process.env.EMAIL_RETRY_BACKOFF_MS = '1000';
process.env.EMAIL_MAX_ATTEMPTS = '3';
// Pushes "on", through test/fake-push.ts; tests send with PushDispatcher.tick().
process.env.PUSH_DRIVER = 'log';
process.env.PUSH_POLL_INTERVAL_MS = '0';
process.env.PUSH_RETRY_BACKOFF_MS = '1000';
process.env.PUSH_MAX_ATTEMPTS = '3';
process.env.IRIS_URL = 'https://iris.test';
initializeTransactions();
