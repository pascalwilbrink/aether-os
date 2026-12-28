import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

// Every test app connects to the run's Postgres and RabbitMQ containers.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
// Tests run the relay themselves (OutboxRelay.relayBatch).
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
process.env.EVALUATION_COST_INTERVAL_MS = '0';
process.env.OUTCOME_PRUNE_INTERVAL_MS = '0';
process.env.REGRESSION_CHECK_INTERVAL_MS = '0';
process.env.SIGNAL_CHECK_INTERVAL_MS = '0';
process.env.OUTCOME_COST_INTERVAL_MS = '0';
process.env.NODE_ENV = 'test';
// Polis is a fake in every test app (test/fake-polis.ts); these only satisfy
// the configuration, as is Pylon (judges are a FakeJudge, test/fake-judge.ts).
process.env.POLIS_URL = 'http://polis.invalid';
process.env.PYLON_URL = 'http://pylon.invalid';
process.env.PISTIS_CLIENT_SECRET = 'kriterion-test-secret';
// Test apps trust the run's test keys (test/tokens.ts) instead of Pistis.
const { tokens } = await import('./tokens.js');
process.env.PISTIS_ISSUER = tokens.issuer;
process.env.PISTIS_JWKS = JSON.stringify(tokens.jwks);
initializeTransactions();
