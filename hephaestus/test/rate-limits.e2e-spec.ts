import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';

import { publishedAgent } from './agora.js';
import { createApp } from './app.js';
import { asMember } from './auth.js';
import type { FakePolis } from './fake-polis.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const versionBody = {
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: ['chat'],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
};

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS =
    'tasks.create=2/86400,tasks.create.organization=3/86400,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let key = 0;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits creating tasks per caller and per organization, in Hephaestus's database", async () => {
    const orgId = polis.organization();
    const projectId = polis.project(orgId);
    const { agentId } = await publishedAgent(app, orgId, versionBody);
    const alice = await asMember(app, orgId, ['owner']);
    const bob = await asMember(app, orgId, ['owner'], {}, 'user-2');
    const create = (client: typeof alice) =>
      client
        .post(`/v1/organizations/${orgId}/projects/${projectId}/tasks`)
        .set('idempotency-key', `key-${++key}`)
        .send({
          title: 'Fix the login bug',
          description: 'Users can’t sign in.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
        });

    await create(alice).expect(201);
    await create(alice).expect(201);
    const refused = await create(alice).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // Alice's refusal didn't use up the organization's room.
    await create(bob).expect(201);
    await create(bob).expect(429);

    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      { key: `tasks.create.organization:organization:${orgId}`, count: 3 },
      { key: 'tasks.create:principal:user-1', count: 2 },
      { key: 'tasks.create:principal:user-2', count: 1 },
    ]);
  });
});
