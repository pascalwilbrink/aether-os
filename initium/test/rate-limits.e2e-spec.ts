import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asPerson, createApp } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  process.env.RATE_LIMITS = 'onboardings.create=2/3600,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('limits starting onboardings per person', async () => {
    const olga = await asPerson(app, uuidv7());
    await olga.post('/v1/onboardings').expect(201);
    // Starting again returns the one in progress, and still counts.
    await olga.post('/v1/onboardings').expect(200);
    const refused = await olga.post('/v1/onboardings').expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // Another person isn't affected.
    await (await asPerson(app, uuidv7())).post('/v1/onboardings').expect(201);
  });
});
