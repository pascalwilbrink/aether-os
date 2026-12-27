import { createHash, randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { decodeJwt } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { createApp, operatorAgent } from './app.js';
import { FakePolisDirectory } from './fake-polis-directory.js';
import { upstream } from './fake-upstream.js';
import { passkeyOfferIn, SoftAuthenticator } from './soft-authenticator.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

const REDIRECT_URI = 'http://localhost:3000/auth/callback';

const path = (location: string) => {
  const url = new URL(location, 'http://127.0.0.1');
  return url.pathname + url.search;
};

type Agent = ReturnType<typeof request.agent>;

describe('Signing in with an external OpenID Connect provider (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolisDirectory;

  beforeEach(async () => {
    upstream.reset();
    polis = new FakePolisDirectory().addOrganization(ORG);
    app = await createApp(polis);
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  /** Starts Iris's authorization request: the browser and the sign-in page's URL. */
  async function begin(resource?: string) {
    const agent = request.agent(app.getHttpServer());
    const verifier = randomBytes(32).toString('base64url');
    const params = new URLSearchParams({
      client_id: 'iris',
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: 'openid profile email api',
      state: 'iris-state',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(resource ? { resource } : {}),
    });
    const res = await agent.get(`/oidc/auth?${params}`).expect(303);
    return { agent, verifier, interaction: path(res.headers.location) };
  }

  /** Clicks "Sign in with Acme" and lets the upstream answer: Pistis's callback URL. */
  async function viaUpstream(
    agent: Agent,
    interaction: string,
    provider = 'acme',
  ) {
    const page = await agent.get(interaction).expect(200);
    expect(page.text).toContain(
      `href="${interaction}/upstream/${provider}">Sign in with Acme`,
    );

    const start = await agent
      .get(`${interaction}/upstream/${provider}`)
      .expect(303);
    const authorize = new URL(start.headers.location);
    expect(authorize.origin).toBe(upstream.issuer);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('redirect_uri')).toBe(
      `http://127.0.0.1/interaction/callback/${provider}`,
    );

    const answer = await fetch(authorize, { redirect: 'manual' });
    return path(answer.headers.get('location')!);
  }

  /** Follows Pistis's redirects to Iris's redirect URI, or returns the page it stops at. */
  async function follow(agent: Agent, location: string) {
    let res = await agent.get(location);
    for (let hops = 0; hops < 8 && res.status === 303; hops++) {
      const next: string = res.headers.location;
      if (next.startsWith(REDIRECT_URI)) {
        return { res, callback: new URL(next) };
      }
      res = await agent.get(path(next));
    }
    return { res, callback: null };
  }

  async function signIn() {
    const { agent, verifier, interaction } = await begin();
    const { callback } = await follow(
      agent,
      await viaUpstream(agent, interaction),
    );
    expect(callback?.searchParams.get('state')).toBe('iris-state');

    const token = await http()
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: callback!.searchParams.get('code')!,
        redirect_uri: REDIRECT_URI,
        client_id: 'iris',
        code_verifier: verifier,
      })
      .expect(200);
    const claims = decodeJwt(
      (token.body as { access_token: string }).access_token,
    );
    // A provider's sign-in, without its own second factor (docs/mfa.md).
    expect(claims.amr).toEqual(['fed']);
    return claims.sub!;
  }

  async function exchange(callback: URL, verifier: string) {
    const token = await http()
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: callback.searchParams.get('code')!,
        redirect_uri: REDIRECT_URI,
        client_id: 'iris',
        code_verifier: verifier,
      })
      .expect(200);
    return decodeJwt((token.body as { access_token: string }).access_token);
  }

  it('creates a user on the first sign-in and signs them in again later', async () => {
    const userId = await signIn();

    const user = await (
      await operatorAgent(app)
    )
      .get(`/v1/users/${userId}`)
      .expect(200);
    expect(user.body).toMatchObject({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
    });
    const identities = await (
      await operatorAgent(app)
    )
      .get(`/v1/users/${userId}/providers`)
      .expect(200);
    expect(identities.body.items).toEqual([
      expect.objectContaining({
        provider: 'acme',
        subject: 'upstream-1',
        emailVerified: true,
      }),
    ]);

    await expect(signIn()).resolves.toBe(userId);
  });

  it('never matches an existing user by email', async () => {
    const existing = await (
      await operatorAgent(app)
    )
      .post('/v1/users')
      .send({
        displayName: 'Ada',
        email: 'ada@example.com',
        password: {
          login: 'ada@example.com',
          password: 'a long enough password',
        },
      })
      .expect(201);

    const userId = await signIn();
    expect(userId).not.toBe((existing.body as { id: string }).id);
  });

  it('signs in a user who linked the upstream identity', async () => {
    const existing = await (
      await operatorAgent(app)
    )
      .post('/v1/users')
      .send({
        displayName: 'Ada',
        email: 'ada@example.com',
        provider: {
          provider: 'acme',
          subject: 'upstream-1',
          email: null,
          emailVerified: false,
        },
      })
      .expect(201);

    await expect(signIn()).resolves.toBe((existing.body as { id: string }).id);
  });

  it('shows the sign-in page again when the upstream refuses', async () => {
    upstream.nextError = 'access_denied';
    const { agent, interaction } = await begin();
    const { res, callback } = await follow(
      agent,
      await viaUpstream(agent, interaction),
    );

    expect(callback).toBeNull();
    expect(res.status).toBe(400);
    expect(res.text).toContain('Acme did not sign you in.');
    expect(upstream.tokenRequests).toBe(0);
  });

  it('rejects an ID token with the wrong nonce', async () => {
    upstream.nonceOverride = 'someone-elses-nonce';
    const { agent, interaction } = await begin();
    const { res, callback } = await follow(
      agent,
      await viaUpstream(agent, interaction),
    );

    expect(callback).toBeNull();
    expect(res.text).toContain(
      'Signing in with Acme failed. Please try again.',
    );
  });

  it('redeems each upstream answer once', async () => {
    const { agent, interaction } = await begin();
    const answer = await viaUpstream(agent, interaction);
    const relay = await agent.get(answer).expect(303);
    await follow(agent, path(relay.headers.location));

    const again = await agent.get(path(relay.headers.location));
    expect(again.status).not.toBe(303);
    expect(upstream.tokenRequests).toBe(1);
  });

  it('refuses an upstream answer it did not ask for', async () => {
    const res = await http()
      .get('/interaction/callback/acme?code=x&state=forged')
      .expect(400);
    expect(res.text).toContain('This sign-in has expired.');
  });

  it('only finishes a sign-in in the browser that started it', async () => {
    const { agent, interaction } = await begin();
    const answer = await viaUpstream(agent, interaction);
    const relay = await agent.get(answer).expect(303);

    // Another browser, without the interaction's cookie.
    const res = await http().get(path(relay.headers.location));
    expect(res.status).toBe(400);
    expect(res.text).toContain('was started in another browser');
    expect(upstream.tokenRequests).toBe(0);
  });

  it('refuses disabled users', async () => {
    const userId = await signIn();
    await (
      await operatorAgent(app)
    )
      .post(`/v1/users/${userId}/disable`)
      .expect(200);

    const { agent, interaction } = await begin();
    const { res } = await follow(agent, await viaUpstream(agent, interaction));
    expect(res.status).toBe(401);
    expect(res.text).toContain('This account is disabled.');
  });

  it('records signing in to an organization through the provider, and a disabled account trying, for its audit log', async () => {
    const userId = await signIn();
    polis.addMember(userId, ORG, ['member']);
    const resource = `urn:aether-os:org:${ORG}`;

    const first = await begin(resource);
    const { callback } = await follow(
      first.agent,
      await viaUpstream(first.agent, first.interaction),
    );
    expect(callback?.searchParams.get('code')).toBeTruthy();

    await (
      await operatorAgent(app)
    )
      .post(`/v1/users/${userId}/disable`)
      .expect(200);
    const second = await begin(resource);
    const { res } = await follow(
      second.agent,
      await viaUpstream(second.agent, second.interaction),
    );
    expect(res.status).toBe(401);

    // The failure is recorded in the background.
    const events = async () =>
      (
        await app.get(DataSource).query<
          {
            message: { eventType: string; actor: unknown; payload: object };
          }[]
        >(`SELECT message FROM outbox WHERE message->>'eventType' LIKE 'sign-in.%' ORDER BY created_at, id`)
      ).map(({ message }) => message);
    let recorded = await events();
    for (let attempt = 0; attempt < 50 && recorded.length < 2; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      recorded = await events();
    }
    expect(recorded).toEqual([
      expect.objectContaining({
        eventType: 'sign-in.succeeded',
        actor: { sub: userId, sub_type: 'user' },
        payload: {
          userId,
          clientId: 'iris',
          method: 'external',
          provider: 'acme',
        },
      }),
      expect.objectContaining({
        eventType: 'sign-in.failed',
        actor: null,
        payload: {
          userId,
          clientId: 'iris',
          method: 'external',
          provider: 'acme',
          reason: 'user_disabled',
        },
      }),
    ]);
  });

  it("has a provider's user set up Pistis's second factor where an organization requires it", async () => {
    const userId = await signIn();
    polis.addMember(userId, ORG, ['member']).requireMfa(ORG, 'everyone');
    const resource = `urn:aether-os:org:${ORG}`;

    const first = await begin(resource);
    const setup = await follow(
      first.agent,
      await viaUpstream(first.agent, first.interaction),
    );
    expect(setup.callback).toBeNull();
    expect(setup.res.text).toContain('Set up two-step sign-in');
    const key = new SoftAuthenticator('http://127.0.0.1');
    const offer = passkeyOfferIn(setup.res.text);
    const added = await first.agent
      .post(offer.action)
      .type('form')
      .send({
        challengeId: offer.challengeId,
        credential: JSON.stringify(key.create(offer.options)),
      })
      .expect(200);
    const done = await first.agent
      .post(/action="([^"]+\/setup\/done)"/.exec(added.text)![1])
      .expect(303);
    const { callback } = await follow(first.agent, path(done.headers.location));
    // The provider said nothing of a second factor of its own.
    expect((await exchange(callback!, first.verifier)).amr).toEqual([
      'fed',
      'hwk',
      'mfa',
    ]);

    // Next time: the provider, then the key.
    const second = await begin(resource);
    const asked = await follow(
      second.agent,
      await viaUpstream(second.agent, second.interaction),
    );
    expect(asked.res.text).toContain('Confirm it&apos;s you');

    // Where nothing requires it, the provider alone.
    const third = await begin();
    const plain = await follow(
      third.agent,
      await viaUpstream(third.agent, third.interaction),
    );
    expect(plain.callback?.searchParams.get('code')).toBeTruthy();
  });

  it("counts the provider's own second factor where an organization requires one", async () => {
    const userId = await signIn();
    polis.addMember(userId, ORG, ['member']).requireMfa(ORG, 'everyone');
    const resource = `urn:aether-os:org:${ORG}`;

    // The provider used one (its amr): straight through, `fed mfa`.
    upstream.nextAccount = { ...upstream.nextAccount, amr: ['pwd', 'mfa'] };
    const first = await begin(resource);
    const through = await follow(
      first.agent,
      await viaUpstream(first.agent, first.interaction),
    );
    // Pistis asked for it (the provider's `acrValues`).
    expect(upstream.lastAcrValues).toBe(
      'http://schemas.openid.net/pape/policies/2007/06/multi-factor',
    );
    expect((await exchange(through.callback!, first.verifier)).amr).toEqual([
      'fed',
      'mfa',
    ]);

    // Or said so with its acr.
    upstream.nextAccount = {
      ...upstream.nextAccount,
      amr: undefined,
      acr: 'http://schemas.openid.net/pape/policies/2007/06/multi-factor',
    };
    const second = await begin(resource);
    const byAcr = await follow(
      second.agent,
      await viaUpstream(second.agent, second.interaction),
    );
    expect(byAcr.callback?.searchParams.get('code')).toBeTruthy();

    // A password alone at the provider: Pistis's own factor, set up first.
    upstream.nextAccount = {
      ...upstream.nextAccount,
      amr: ['pwd'],
      acr: undefined,
    };
    const third = await begin(resource);
    const setup = await follow(
      third.agent,
      await viaUpstream(third.agent, third.interaction),
    );
    expect(setup.callback).toBeNull();
    expect(setup.res.text).toContain('Set up two-step sign-in');
  });

  it('leaves second factors to Pistis for a provider configured so', async () => {
    // `acme-strict`: the provider's mfa doesn't count.
    upstream.nextAccount = { ...upstream.nextAccount, amr: ['pwd', 'mfa'] };
    const first = await begin();
    const callbackUrl = await viaUpstream(
      first.agent,
      first.interaction,
      'acme-strict',
    );
    expect(upstream.lastAcrValues).toBeNull();
    // Nothing requires it yet: a first factor, `fed` alone.
    const plain = await follow(first.agent, callbackUrl);
    const claims = await exchange(plain.callback!, first.verifier);
    expect(claims.amr).toEqual(['fed']);
    const userId = claims.sub!;

    polis.addMember(userId, ORG, ['member']).requireMfa(ORG, 'everyone');
    const second = await begin(`urn:aether-os:org:${ORG}`);
    const setup = await follow(
      second.agent,
      await viaUpstream(second.agent, second.interaction, 'acme-strict'),
    );
    expect(setup.res.text).toContain('Set up two-step sign-in');
    const key = new SoftAuthenticator('http://127.0.0.1');
    const offer = passkeyOfferIn(setup.res.text);
    const added = await second.agent
      .post(offer.action)
      .type('form')
      .send({
        challengeId: offer.challengeId,
        credential: JSON.stringify(key.create(offer.options)),
      })
      .expect(200);
    await second.agent
      .post(/action="([^"]+\/setup\/done)"/.exec(added.text)![1])
      .expect(303);

    // With a factor, it's asked after the provider like after a password,
    // even where nothing requires it.
    const third = await begin();
    const asked = await follow(
      third.agent,
      await viaUpstream(third.agent, third.interaction, 'acme-strict'),
    );
    expect(asked.callback).toBeNull();
    expect(asked.res.text).toContain('Confirm it&apos;s you');
  });
});
