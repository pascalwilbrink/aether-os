import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EVENTS_OPTIONS } from '../event/events.options.js';
import {
  ErasureLedger,
  erasureKey,
  erasureLedgerFromEnv,
  NoErasureLedger,
  S3ErasureLedger,
} from './erasure-ledger.js';
import { ErasureLedgerModule } from './erasure-ledger.module.js';

const event = {
  eventId: '0194a3f0-0000-7000-8000-000000000001',
  eventType: 'user.deleted',
  schemaVersion: 1,
  aggregateId: 'u1',
  aggregateVersion: 4,
  occurredAt: '2026-12-29T10:15:00.123Z',
  organizationId: null,
  projectId: null,
  actor: { sub: 'u1', subType: 'user' },
  payload: { userId: 'u1' },
};

const env = {
  ERASURE_LEDGER_ENDPOINT: 'https://backups.example.com',
  ERASURE_LEDGER_BUCKET: 'aether-backups',
  ERASURE_LEDGER_PREFIX: 'prod/',
  ERASURE_LEDGER_REGION: 'eu-west-1',
  ERASURE_LEDGER_ACCESS_KEY_ID: 'k',
  ERASURE_LEDGER_SECRET_ACCESS_KEY: 's',
};

@Global()
@Module({
  providers: [
    { provide: EVENTS_OPTIONS, useValue: { service: 'pistis', publish: [] } },
  ],
  exports: [EVENTS_OPTIONS],
})
class EventsOptionsModule {}

async function app(fetched: (url: string, init: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) =>
    fetched(url, init),
  );
  vi.stubGlobal('fetch', fetchMock);
  const moduleRef = await Test.createTestingModule({
    imports: [
      EventEmitterModule.forRoot(),
      EventsOptionsModule,
      ErasureLedgerModule.forRootAsync({
        events: ['user.deleted'],
        useFactory: () => env,
      }),
    ],
  }).compile();
  await moduleRef.init();
  return { emitter: moduleRef.get(EventEmitter2), fetchMock, moduleRef };
}

describe('the erasure ledger', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is off without a bucket, and wants every other variable with one', () => {
    expect(
      erasureLedgerFromEnv({ ...env, ERASURE_LEDGER_BUCKET: undefined }),
    ).toBeInstanceOf(NoErasureLedger);
    expect(erasureLedgerFromEnv(env)).toBeInstanceOf(S3ErasureLedger);
    expect(() =>
      erasureLedgerFromEnv({
        ...env,
        ERASURE_LEDGER_SECRET_ACCESS_KEY: undefined,
      }),
    ).toThrow(/ERASURE_LEDGER_SECRET_ACCESS_KEY/);
  });

  it('names an entry by its time, so they list in order', () => {
    expect(
      erasureKey('prod/', {
        ...event,
        service: 'pistis',
        organizationId: null,
        projectId: null,
      }),
    ).toBe(
      'prod/erasures/20261229T101500.123Z-pistis-user.deleted-0194a3f0-0000-7000-8000-000000000001.json',
    );
  });

  it('writes the service’s erasure events as they’re emitted', async () => {
    const { emitter, fetchMock } = await app(() => new Response(null));
    await emitter.emitAsync('pistis.user.deleted', event);
    await emitter.emitAsync('pistis.user.updated', event);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://backups.example.com/aether-backups/prod/erasures/20261229T101500.123Z-pistis-user.deleted-0194a3f0-0000-7000-8000-000000000001.json',
    );
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({
      eventId: event.eventId,
      service: 'pistis',
      eventType: 'user.deleted',
      occurredAt: event.occurredAt,
      aggregateId: 'u1',
      organizationId: null,
      projectId: null,
      payload: { userId: 'u1' },
    });
  });

  it('fails the emit when the storage refuses, so the erasure rolls back', async () => {
    const { emitter, moduleRef } = await app(
      () => new Response(null, { status: 403 }),
    );
    expect(moduleRef.get(ErasureLedger).enabled).toBe(true);
    await expect(
      emitter.emitAsync('pistis.user.deleted', event),
    ).rejects.toThrow(/answered 403/);
  });
});
