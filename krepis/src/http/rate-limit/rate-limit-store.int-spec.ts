import 'reflect-metadata';

import { inject } from 'vitest';
import { DataSource } from 'typeorm';

import { postgresOptions } from '../../database/postgres.js';
import { PostgresRateLimitStore } from './rate-limit-store.js';
import { RateLimitWindowEntity } from './rate-limit-window.entity.js';

describe('PostgresRateLimitStore', () => {
  let dataSource: DataSource;
  let store: PostgresRateLimitStore;
  const count = {
    key: 'tasks.create:principal:u-1',
    limit: 2,
    windowMs: 60_000,
  };
  const at = Date.UTC(2026, 11, 9, 12, 0, 50);

  beforeEach(async () => {
    dataSource = new DataSource({
      ...postgresOptions({
        url: inject('databaseUrl'),
        entities: [RateLimitWindowEntity],
      }),
      synchronize: true,
      dropSchema: true,
    });
    await dataSource.initialize();
    store = new PostgresRateLimitStore(dataSource);
  });

  afterEach(async () => {
    await dataSource.destroy();
  });

  it('counts in the shared window, refusing past the limit', async () => {
    const other = new PostgresRateLimitStore(dataSource);
    expect(await store.take(count, at)).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(await other.take(count, at)).toEqual({
      allowed: true,
      remaining: 0,
    });
    expect(await store.peek(count, at)).toEqual({
      allowed: false,
      retryAfterSeconds: 10,
    });
    expect(await other.take(count, at + 1000)).toEqual({
      allowed: false,
      retryAfterSeconds: 9,
    });
    // An instance whose clock is behind still counts in the newer window.
    expect(await store.take(count, at + 20_000)).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(await other.take(count, at - 1000)).toMatchObject({ allowed: true });
  });

  it('counts the same window from many requests at once', async () => {
    const many = { ...count, limit: 10 };
    const results = await Promise.all(
      Array.from({ length: 15 }, () => store.take(many, at)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
  });

  it('forgets a key on reset, and only that key', async () => {
    await store.take(count, at);
    await store.take(count, at);
    await store.take({ ...count, key: 'other' }, at);
    await store.reset(count.key);
    expect(await store.peek(count, at)).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(await store.peek({ ...count, key: 'other' }, at)).toEqual({
      allowed: true,
      remaining: 0,
    });
  });

  it('prunes ended windows', async () => {
    await store.take(count, at);
    await store.take({ ...count, key: 'other' }, at + 120_000);
    expect(await store.prune(new Date(at + 60_000))).toBe(1);
    const rows: { key: string }[] = await dataSource.query(
      'SELECT key FROM rate_limit_windows',
    );
    expect(rows.map((r) => r.key)).toEqual(['other']);
  });

  it('allows requests when the database is gone', async () => {
    await dataSource.destroy();
    expect(await store.take(count, at)).toEqual({
      allowed: true,
      remaining: 2,
    });
    await dataSource.initialize();
  });
});
