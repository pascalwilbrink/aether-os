import { createHash, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';

import { asTask, createApp } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS =
    'files.create=2/86400,files.create.organization=3/86400,default=off';
});

const BYTES = Buffer.from('Hello, World!');
const declare = {
  fileName: 'hello.txt',
  contentType: 'text/plain',
  sizeBytes: BYTES.length,
  sha256: createHash('sha256').update(BYTES).digest('hex'),
};

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits declaring files per caller and per organization, in Loculus's database", async () => {
    const orgId = randomUUID();
    const first = randomUUID();
    const second = randomUUID();
    const files = (projectId: string) =>
      `/v1/organizations/${orgId}/projects/${projectId}/files`;
    // Two tasks' tokens: distinct service accounts in one organization.
    const taskA = await asTask(app, orgId, first);
    const taskB = await asTask(app, orgId, second, 'sa-2');

    await taskA.post(files(first)).send(declare).expect(201);
    await taskA.post(files(first)).send(declare).expect(201);
    const refused = await taskA.post(files(first)).send(declare).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // The refusal didn't use up the organization's room.
    await taskB.post(files(second)).send(declare).expect(201);
    await taskB.post(files(second)).send(declare).expect(429);

    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      { key: `files.create.organization:organization:${orgId}`, count: 3 },
      { key: 'files.create:principal:sa-1', count: 2 },
      { key: 'files.create:principal:sa-2', count: 1 },
    ]);
  });
});
