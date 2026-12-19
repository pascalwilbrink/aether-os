import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, createApp } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS = 'policies.check=2/86400,default=off';
});

const allow = {
  path: 'tool_call.rego',
  content: `package policy.tool_call

default decision := {"decision": "allow"}
`,
};

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;
  const organizationId = uuidv7();
  const base = `/v1/organizations/${organizationId}/policy-sets`;

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('limits what runs OPA (checking and publishing) per caller, together', async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const set = (
      await admin
        .post(base)
        .send({ name: 'Guardrails', scope: 'organization' })
        .expect(201)
    ).body as { id: string };
    const version = (
      await admin
        .post(`${base}/${set.id}/versions`)
        .send({ modules: [allow] })
        .expect(201)
    ).body as { id: string };
    const path = `${base}/${set.id}/versions/${version.id}`;

    await admin.post(`${path}/check`).expect(200);
    await admin.post(`${path}/check`).expect(200);
    const refused = await admin.post(`${path}/publish`).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // Other routes have no limit of their own (and the default is off here).
    await admin.get(path).expect(200);
  });
});
