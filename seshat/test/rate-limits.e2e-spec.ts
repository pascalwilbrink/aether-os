import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import type { App } from 'supertest/types.js';

import { asMember, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS = 'knowledge.search=2/86400,default=off';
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

  it("limits searching per caller, a project's and a department's together", async () => {
    const orgId = polis.organization();
    const projectId = polis.project(orgId);
    const departmentId = '0193a1b2-c3d4-7e5f-8a9b-00000000dddd';
    const alice = await asMember(app, orgId, ['admin']);
    const bob = await asMember(app, orgId, ['admin'], { sub: 'user-2' });
    const project = `/v1/organizations/${orgId}/projects/${projectId}/knowledge/search`;
    const department = `/v1/organizations/${orgId}/departments/${departmentId}/knowledge/search`;

    await alice.post(project).send({ query: 'postgres' }).expect(200);
    await alice.post(department).send({ query: 'postgres' }).expect(200);
    const refused = await alice
      .post(project)
      .send({ query: 'postgres' })
      .expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    await bob.post(project).send({ query: 'postgres' }).expect(200);
  });
});
