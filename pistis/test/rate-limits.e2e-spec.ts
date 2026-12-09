import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';

import { createApp, operatorAgent, type RateLimitSettings } from './app.js';

const PASSWORD = 'a long enough password';

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;

  afterEach(async () => {
    await app.close();
  });

  async function start(settings: RateLimitSettings) {
    app = await createApp(undefined, { rateLimits: settings });
    const operator = await operatorAgent(app);
    for (const login of ['ada@example.com', 'grace@example.com']) {
      await operator
        .post('/v1/users')
        .send({
          displayName: login,
          email: login,
          password: { login, password: PASSWORD },
        })
        .expect(201);
    }
  }

  /** A browser at the sign-in page, its address given with X-Forwarded-For. */
  async function signInPage(address = '203.0.113.7') {
    const agent = request.agent(app.getHttpServer());
    const params = new URLSearchParams({
      client_id: 'iris',
      response_type: 'code',
      redirect_uri: 'http://localhost:3000/auth/callback',
      scope: 'openid',
      code_challenge: 'x'.repeat(43),
      code_challenge_method: 'S256',
    });
    const res = await agent.get(`/oidc/auth?${params}`).expect(303);
    const interaction = new URL(res.headers.location, 'http://127.0.0.1')
      .pathname;
    return (login: string, password: string) =>
      agent
        .post(`${interaction}/login`)
        .set('X-Forwarded-For', address)
        .type('form')
        .send({ login, password });
  }

  it('refuses a login after too many failures, even with the right password', async () => {
    await start({ SIGN_IN_FAILURES_PER_LOGIN: 2 });
    const signIn = await signInPage();

    await signIn('ada@example.com', 'wrong').expect(401);
    await signIn('ADA@example.com ', 'wrong').expect(401);

    const refused = await signIn('ada@example.com', PASSWORD).expect(429);
    // Until the window ends: windows are aligned to their length (15
    // minutes), so every instance counts in the same one.
    const wait = Number(refused.headers['retry-after']);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(900);
    expect(refused.text).toContain('Too many failed sign-in attempts.');
    const minutes = Math.ceil(wait / 60);
    expect(refused.text).toContain(
      `Try again in ${minutes <= 1 ? 'a minute' : `${minutes} minutes`}.`,
    );

    // Another login, from the same address, is still tried.
    await signIn('grace@example.com', PASSWORD).expect(303);
    // Counted in Pistis's database, shared by its instances, without the
    // login itself (hashed).
    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      { key: 'sign-in.failures:address:203.0.113.7', count: 2 },
      {
        key: expect.stringMatching(/^sign-in\.failures:login:[0-9a-f]{64}$/),
        count: 2,
      },
    ]);
  });

  it("forgets a login's failures once it signs in", async () => {
    await start({ SIGN_IN_FAILURES_PER_LOGIN: 2 });

    await (await signInPage())('ada@example.com', 'wrong').expect(401);
    await (await signInPage())('ada@example.com', PASSWORD).expect(303);

    const signIn = await signInPage();
    await signIn('ada@example.com', 'wrong').expect(401);
    await signIn('ada@example.com', 'wrong').expect(401);
    await signIn('ada@example.com', PASSWORD).expect(429);
  });

  it('refuses an address after too many failures, across logins', async () => {
    await start({ SIGN_IN_FAILURES_PER_IP: 3 });
    const signIn = await signInPage('203.0.113.7');

    await signIn('ada@example.com', 'wrong').expect(401);
    await signIn('grace@example.com', 'wrong').expect(401);
    await signIn('nobody@example.com', 'wrong').expect(401);
    await signIn('grace@example.com', PASSWORD).expect(429);

    // Another address (through a proxy Pistis trusts) is still tried.
    await (
      await signInPage('198.51.100.1')
    )('grace@example.com', PASSWORD).expect(303);
  });

  it('never counts successful sign-ins', async () => {
    await start({ SIGN_IN_FAILURES_PER_IP: 1, SIGN_IN_FAILURES_PER_LOGIN: 1 });

    for (let i = 0; i < 3; i++) {
      await (await signInPage())('ada@example.com', PASSWORD).expect(303);
    }
  });

  it('limits token requests per address, as an OAuth error', async () => {
    await start({ TOKEN_REQUESTS_PER_IP_PER_MINUTE: 2 });
    const token = () =>
      request(app.getHttpServer())
        .post('/oidc/token')
        .set('X-Forwarded-For', '203.0.113.9')
        .auth('hephaestus', 'hephaestus-test-secret')
        .type('form')
        .send({ grant_type: 'client_credentials', scope: 'platform:read' });

    await token().expect(200);
    await token().expect(200);
    const refused = await token().expect(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(refused.body).toEqual({
      error: 'temporarily_unavailable',
      error_description: 'Too many token requests. Try again later.',
    });
  });
});
