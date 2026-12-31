import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

// Every test app connects to the run's Postgres container.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
// Tests run the relay themselves (OutboxRelay.relayBatch).
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
process.env.INVITATION_EXPIRY_INTERVAL_MS = '0';
process.env.ORGANIZATION_DELETION_INTERVAL_MS = '0';
// Exports (organization-exports.e2e-spec.ts): the worker's tick is called by
// the test, and Polis waits for one other service's part.
process.env.ORGANIZATION_EXPORT_INTERVAL_MS = '0';
process.env.ORGANIZATION_EXPORTING_SERVICES = 'agora';
// Polis waits for these two to purge a deleted organization (organization-deletion.service.int-spec.ts).
process.env.ORGANIZATION_PURGING_SERVICES = 'agora,kerykes';
process.env.NODE_ENV = 'test';
// Test apps trust the run's test keys (test/tokens.ts) instead of Pistis.
const { tokens } = await import('./tokens.js');
process.env.PISTIS_ISSUER = tokens.issuer;
process.env.PISTIS_JWKS = JSON.stringify(tokens.jwks);
initializeTransactions();
