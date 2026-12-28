import 'reflect-metadata';

import { inject } from 'vitest';

import { initializeTransactions } from '@aether-os/krepis';

// Every test app connects to the run's Postgres and RabbitMQ containers.
process.env.DATABASE_URL = inject('databaseUrl');
process.env.RABBITMQ_URL = inject('rabbitmqUrl');
process.env.OUTBOX_RELAY_INTERVAL_MS = '0';
// Tests drive the stream's poller themselves (MeetingChangesService.poll).
process.env.MEETING_STREAM_POLL_MS = '0';
// Tests run the bots' dispatcher and media collector themselves (tick()).
process.env.BOT_DISPATCH_POLL_MS = '0';
process.env.PISTIS_CLIENT_SECRET = 'not-used-polis-is-faked';
process.env.POLIS_URL = 'http://polis.invalid';
process.env.NODE_ENV = 'test';
// Test apps trust the run's test keys (test/tokens.ts) instead of Pistis.
const { tokens } = await import('./tokens.js');
process.env.PISTIS_ISSUER = tokens.issuer;
process.env.PISTIS_JWKS = JSON.stringify(tokens.jwks);
initializeTransactions();
