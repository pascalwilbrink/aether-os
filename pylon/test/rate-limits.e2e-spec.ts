import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';

import { asMember, createApp, taskToken } from './app.js';
import type { FakePolis } from './fake-polis.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS =
    'models.call=2/86400,models.call.organization=5/86400,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits model calls per caller and per organization, in Pylon's database", async () => {
    const orgId = polis.organization();
    const projectId = polis.project(orgId);
    const owner = await asMember(app, orgId, ['owner']);
    await owner
      .put(`/v1/organizations/${orgId}/model-keys/anthropic`)
      .send({ apiKey: 'anthropic-org-key' })
      .expect(200);
    const token = await taskToken(orgId, projectId);
    const call = () =>
      request(app.getHttpServer())
        .post('/v1/providers/anthropic/v1/messages')
        .set('x-api-key', token)
        .set('anthropic-version', '2023-06-01')
        .send({
          model: 'claude-sonnet-5-5',
          max_tokens: 100,
          messages: [{ role: 'user', content: 'Hi' }],
        });

    await call().expect(200);
    await call().expect(200);
    const refused = await call().expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // The caller's refusal didn't use up the organization's room.
    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      { key: `models.call.organization:organization:${orgId}`, count: 2 },
      { key: 'models.call:principal:service-account-1', count: 2 },
    ]);
  });
});
