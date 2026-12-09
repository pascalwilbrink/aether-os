import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';

import { createApp } from './app.js';
import { asOperator, asUser } from './auth.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  process.env.RATE_LIMITS = 'organizations.create=2/3600,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits creating organizations per caller, in Polis's database", async () => {
    const alice = await asUser(app, 'user-1');
    const create = (client: typeof alice, slug: string) =>
      client.post('/v1/organizations').send({ name: 'Acme', slug });

    await create(alice, 'acme-1').expect(201);
    await create(alice, 'acme-2').expect(201);
    const refused = await create(alice, 'acme-3').expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // Another caller isn't affected, nor a platform service's own token.
    await create(await asUser(app, 'user-2'), 'beta').expect(201);
    await create(await asOperator(app), 'gamma').expect(201);

    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    // One rule: the refused request was counted too (Krepis only takes).
    expect(rows).toEqual([
      { key: 'organizations.create:principal:user-1', count: 3 },
      { key: 'organizations.create:principal:user-2', count: 1 },
    ]);
  });
});
