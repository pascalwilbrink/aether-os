import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { filesTemplate } from '../libs/packages/src/testing/packages.js';
import { asMember, createApp } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS =
    'packages=2/86400,packages.organization=5/86400,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;
  const organizationId = uuidv7();

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits package writes per caller and per organization, in Archeion's database", async () => {
    const member = await asMember(app, organizationId, ['member']);
    const validate = () =>
      member
        .post(`/v1/organizations/${organizationId}/validations`)
        .send({ files: filesTemplate() });

    await validate().expect(200);
    await validate().expect(200);
    const refused = await validate().expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      {
        key: `packages.organization:organization:${organizationId}`,
        count: 2,
      },
      { key: 'packages:principal:user-1', count: 2 },
    ]);
  });
});
