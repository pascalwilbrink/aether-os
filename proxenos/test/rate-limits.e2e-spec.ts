import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { webhookSignature } from '@proxenos/github';

import { createApp, WEBHOOK_SECRET } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS = 'webhooks.github.refused=2/86400';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('refuses an address after too many refused deliveries, never counting good ones', async () => {
    const body = Buffer.from(JSON.stringify({ zen: 'Keep it simple.' }));
    let delivery = 0;
    const deliver = (address: string, signature: string) =>
      request(app.getHttpServer())
        .post('/v1/webhooks/github')
        .set('x-forwarded-for', address)
        .set('content-type', 'application/json')
        .set('x-github-event', 'ping')
        .set('x-github-delivery', `delivery-${++delivery}`)
        .set('x-hub-signature-256', signature)
        .send(body.toString());
    const good = webhookSignature(WEBHOOK_SECRET, body);

    // GitHub's own deliveries never count.
    for (let i = 0; i < 3; i += 1) {
      await deliver('10.1.0.1', good).expect(202);
    }

    await deliver('10.1.0.2', 'sha256=wrong').expect(401);
    await deliver('10.1.0.2', 'sha256=wrong').expect(401);
    const refused = await deliver('10.1.0.2', good).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    // Another address isn't affected.
    await deliver('10.1.0.1', good).expect(202);
  });
});
