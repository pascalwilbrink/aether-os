import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

import { TEST_ACCESS_KEY, TEST_BUCKET, TEST_SECRET_KEY } from './storage.js';

// Every test app connects to the run's Postgres, RabbitMQ and RustFS containers.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
process.env.NODE_ENV = 'test';
process.env.S3_ENDPOINT = inject('storageEndpoint');
process.env.S3_BUCKET = TEST_BUCKET;
process.env.S3_ACCESS_KEY_ID = TEST_ACCESS_KEY;
process.env.S3_SECRET_ACCESS_KEY = TEST_SECRET_KEY;
process.env.S3_FORCE_PATH_STYLE = 'true';
process.env.FILE_MAX_BYTES = String(1024 * 1024);
// Polis is a fake in every test app (test/fake-polis.ts); these only satisfy
// the configuration. The sweeper's timer is off: tests call `sweep`.
process.env.POLIS_URL = 'http://polis.invalid';
process.env.PISTIS_CLIENT_SECRET = 'loculus-test-secret';
process.env.PENDING_FILE_SWEEP_INTERVAL_MS = '0';
// Test apps trust the run's test keys (test/tokens.ts) instead of Pistis.
const { tokens } = await import('./tokens.js');
process.env.PISTIS_ISSUER = tokens.issuer;
process.env.PISTIS_JWKS = JSON.stringify(tokens.jwks);
initializeTransactions();
