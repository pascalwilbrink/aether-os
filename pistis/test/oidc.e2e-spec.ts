import { createHash, randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import {
  createLocalJWKSet,
  decodeJwt,
  jwtVerify,
  type JSONWebKeySet,
} from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { TokenVerifier } from '@pistis/core';

import { createApp, operatorAgent } from './app.js';
import { FakePolisDirectory } from './fake-polis-directory.js';

const ISSUER = 'http://127.0.0.1/oidc';
const REDIRECT_URI = 'http://localhost:3000/auth/callback';
const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER_ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const PASSWORD = 'a long enough password';

const path = (location: string) => {
  const url = new URL(location, 'http://127.0.0.1');
  return url.pathname + url.search;
};

describe('Signing in and issuing tokens (e2e)', () => {
  let polis: FakePolisDirectory;
  let app: INestApplication<App>;
  let userId: string;

  beforeEach(async () => {
    polis = new FakePolisDirectory().addOrganization(ORG);
    app = await createApp(polis);
    const res = await (
      await operatorAgent(app)
    )
      .post('/v1/users')
      .send({
        displayName: 'Ada',
        email: 'ada@example.com',
        password: { login: 'ada@example.com', password: PASSWORD },
      })
      .expect(201);
    userId = (res.body as { id: string }).id;
  });

  afterEach(async () => {
    await app.close();
  });

  /**
   * Iris's side of the authorization code flow with PKCE: start, follow the
   * redirects through sign-in and consent, and end at the redirect URI.
   * Returns the callback URL (a code, or an error) and the PKCE verifier.
   */
  async function authorize(options: {
    resource?: string;
    login?: string;
    password?: string;
    scope?: string;
    /** A browser that may already have Pistis's session. */
    agent?: ReturnType<typeof request.agent>;
    /** Another client than Iris, with its redirect URI. */
    client?: { id: string; redirectUri: string };
  }) {
    const clientId = options.client?.id ?? 'iris';
    const redirectUri = options.client?.redirectUri ?? REDIRECT_URI;
    const agent = options.agent ?? request.agent(app.getHttpServer());
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: options.scope ?? 'openid profile email api offline_access',
      prompt: 'consent',
      state: 'state-1',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ...(options.resource ? { resource: options.resource } : {}),
    });

    let res = await agent.get(`/oidc/auth?${params}`);
    if (res.status !== 303) {
      return { res, verifier, callback: null, agent };
    }
    const interaction = path(res.headers.location);
    expect(interaction).toMatch(/^\/interaction\/[\w-]+$/);

    const page = await agent.get(interaction);
    if (page.status === 303) {
      // Pistis's session signed them in: straight on to consent.
      res = page;
    } else {
      expect(page.text).toContain('<form method="post"');
      res = await agent
        .post(`${interaction}/login`)
        .type('form')
        .send({
          login: options.login ?? 'Ada@Example.com',
          password: options.password ?? PASSWORD,
        });
      if (res.status !== 303) {
        return { res, verifier, callback: null, agent };
      }
    }

    // Back to oidc-provider, which asks for consent, which Pistis decides.
    for (let hops = 0; hops < 6; hops++) {
      const location: string = res.headers.location;
      if (location.startsWith(redirectUri)) {
        return { res, verifier, callback: new URL(location), agent };
      }
      res = await agent.get(path(location)).expect(303);
    }
    throw new Error('Too many redirects');
  }

  async function exchange(
    code: string,
    verifier: string,
    client: { id: string; redirectUri: string } = {
      id: 'iris',
      redirectUri: REDIRECT_URI,
    },
  ) {
    const res = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: client.redirectUri,
        client_id: client.id,
        code_verifier: verifier,
      });
    return res;
  }

  async function verify(token: string) {
    const jwks = await request(app.getHttpServer())
      .get('/oidc/jwks')
      .expect(200);
    const { payload } = await jwtVerify(
      token,
      createLocalJWKSet(jwks.body as JSONWebKeySet),
      {
        issuer: ISSUER,
        audience: 'aether-os',
      },
    );
    return payload;
  }

  it('publishes its discovery document and keys', async () => {
    const res = await request(app.getHttpServer())
      .get('/oidc/.well-known/openid-configuration')
      .expect(200);
    expect(res.body).toMatchObject({
      issuer: ISSUER,
      code_challenge_methods_supported: ['S256'],
    });
    const jwks = await request(app.getHttpServer())
      .get('/oidc/jwks')
      .expect(200);
    expect((jwks.body as JSONWebKeySet).keys[0]).not.toHaveProperty('d');

    // The same public keys at the conventional path, without a token.
    const wellKnown = await request(app.getHttpServer())
      .get('/.well-known/jwks.json')
      .expect(200)
      .expect('cache-control', 'public, max-age=300');
    const kids = (set: JSONWebKeySet) => set.keys.map((key) => key.kid);
    expect(kids(wellKnown.body as JSONWebKeySet)).toEqual(
      kids(jwks.body as JSONWebKeySet),
    );
    for (const key of (wellKnown.body as JSONWebKeySet).keys) {
      expect(key).not.toHaveProperty('d');
    }
    // And a token verifies against it.
    const { callback, verifier } = await authorize({});
    const token = await exchange(callback!.searchParams.get('code')!, verifier);
    await jwtVerify(
      (token.body as { access_token: string }).access_token,
      createLocalJWKSet(wellKnown.body as JSONWebKeySet),
      { issuer: ISSUER, audience: 'aether-os' },
    );
  });

  it('signs in with a password and issues an organization token with roles from Polis', async () => {
    polis
      .addMember(userId, ORG, ['admin', 'member'])
      .grantProject(userId, ORG, PROJECT, 'approver');

    const { callback, verifier } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
    });
    expect(callback?.searchParams.get('state')).toBe('state-1');
    const code = callback!.searchParams.get('code')!;

    const res = await exchange(code, verifier);
    expect(res.status).toBe(200);
    const body = res.body as Record<string, string>;
    expect(body).toMatchObject({
      token_type: 'Bearer',
      scope: expect.stringContaining('api'),
    });
    expect(body.refresh_token).toBeTruthy();

    const claims = await verify(body.access_token);
    expect(claims).toMatchObject({
      sub: userId,
      sub_type: 'user',
      org_id: ORG,
      org_roles: ['admin', 'member'],
      project_roles: { [PROJECT]: 'approver' },
    });
    // What every service's AuthGuard does with it (Krepis).
    await expect(
      app.get(TokenVerifier).verify(body.access_token),
    ).resolves.toMatchObject({
      sub: userId,
      subType: 'user',
      organizationId: ORG,
      organizationRoles: ['admin', 'member'],
    });
    expect(decodeJwt(body.id_token)).toMatchObject({
      sub: userId,
      aud: 'iris',
    });

    // Refreshing asks Polis again: a revoked membership gets no new token.
    polis.removeMember(userId, ORG);
    const refreshed = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: body.refresh_token,
        client_id: 'iris',
      });
    expect(refreshed.status).toBe(400);
    expect(refreshed.body).toMatchObject({ error: 'invalid_grant' });
  });

  it('signs Keramos in on a loopback address, whatever its port', async () => {
    polis.addMember(userId, ORG, ['member']);
    const keramos = {
      id: 'keramos',
      redirectUri: 'http://127.0.0.1:49152/callback',
    };
    const { callback, verifier } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      client: keramos,
    });
    const res = await exchange(
      callback!.searchParams.get('code')!,
      verifier,
      keramos,
    );
    expect(res.status).toBe(200);
    const body = res.body as Record<string, string>;
    expect(body.refresh_token).toBeTruthy();
    expect(await verify(body.access_token)).toMatchObject({
      sub: userId,
      org_id: ORG,
    });
    expect(decodeJwt(body.id_token)).toMatchObject({ aud: 'keramos' });

    // The refresh token works without a secret, for the same organization.
    const refreshed = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: body.refresh_token,
        client_id: 'keramos',
        resource: `urn:aether-os:org:${ORG}`,
      });
    expect(refreshed.status).toBe(200);

    // Another port is as good; another host, or https, isn't.
    const other = await authorize({
      client: { id: 'keramos', redirectUri: 'http://127.0.0.1:3/callback' },
    });
    expect(other.callback?.searchParams.get('code')).toBeTruthy();
    for (const redirectUri of [
      'http://192.0.2.1:49152/callback',
      'http://127.0.0.1:49152/elsewhere',
      'https://127.0.0.1:49152/callback',
    ]) {
      const refused = await authorize({
        client: { id: 'keramos', redirectUri },
      });
      expect(refused.callback).toBeNull();
      expect(refused.res.status).toBe(400);
    }
  });

  it('issues a token without an organization for the platform resource', async () => {
    const { callback, verifier } = await authorize({});
    const res = await exchange(callback!.searchParams.get('code')!, verifier);
    expect(res.status).toBe(200);

    const claims = await verify(
      (res.body as { access_token: string }).access_token,
    );
    expect(claims).toMatchObject({ sub: userId, sub_type: 'user' });
    expect(claims).not.toHaveProperty('org_id');
  });

  it('denies an organization the user is not a member of', async () => {
    const { callback } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
    });
    expect(callback?.searchParams.get('error')).toBe('access_denied');
    expect(callback?.searchParams.get('code')).toBeNull();
  });

  it('denies a suspended organization', async () => {
    polis.addMember(userId, ORG, ['owner']).addOrganization(ORG, 'suspended');
    const { callback } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
    });
    expect(callback?.searchParams.get('error')).toBe('access_denied');
  });

  it('issues tokens for an organization being deleted to its owners only, who may still cancel it', async () => {
    polis.addMember(userId, ORG, ['owner']).addOrganization(ORG, 'deleting');
    const owner = await authorize({ resource: `urn:aether-os:org:${ORG}` });
    const res = await exchange(
      owner.callback!.searchParams.get('code')!,
      owner.verifier,
    );
    expect(res.status).toBe(200);
    expect(
      await verify((res.body as { access_token: string }).access_token),
    ).toMatchObject({ org_id: ORG, org_roles: ['owner'] });

    polis.addMember(userId, ORG, ['admin']);
    const admin = await authorize({ resource: `urn:aether-os:org:${ORG}` });
    expect(admin.callback?.searchParams.get('error')).toBe('access_denied');
  });

  it('shows the sign-in page again for a wrong password', async () => {
    const { res, callback } = await authorize({ password: 'not the password' });
    expect(callback).toBeNull();
    expect(res.status).toBe(401);
    expect(res.text).toContain('The login or password is wrong.');
    expect(res.text).toContain('value="Ada@Example.com"');
  });

  it('issues no tokens to a user disabled after signing in', async () => {
    polis.addMember(userId, ORG, ['member']);
    const { callback, verifier } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
    });
    await (
      await operatorAgent(app)
    )
      .post(`/v1/users/${userId}/disable`)
      .expect(200);

    const res = await exchange(callback!.searchParams.get('code')!, verifier);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'invalid_grant' });
  });

  /** The sign-in events in the outbox, oldest first. */
  const signInEvents = async () =>
    (
      await app.get(DataSource).query<
        {
          message: {
            eventType: string;
            aggregateVersion: number;
            organizationId: string | null;
            actor: { sub: string; sub_type: string } | null;
            payload: Record<string, unknown>;
          };
        }[]
      >(`SELECT message FROM outbox WHERE message->>'eventType' LIKE 'sign-in.%' ORDER BY created_at, id`)
    ).map(({ message }) => message);

  /** Failures are recorded in the background: wait for `count` events. */
  const eventually = async (count: number) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const events = await signInEvents();
      if (events.length >= count) {
        return events;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return signInEvents();
  };

  it('records signing in to an organization, and failing to as a member, for its audit log', async () => {
    polis.addMember(userId, ORG, ['member']).addOrganization(OTHER_ORG);

    // With a password, then again on Pistis's own session (a switch).
    const first = await authorize({ resource: `urn:aether-os:org:${ORG}` });
    expect(first.callback?.searchParams.get('code')).toBeTruthy();
    const again = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      agent: first.agent,
    });
    expect(again.callback?.searchParams.get('code')).toBeTruthy();
    // The platform resource names no organization: nothing recorded.
    await authorize({});

    let events = await signInEvents();
    expect(events).toEqual([
      expect.objectContaining({
        eventType: 'sign-in.succeeded',
        aggregateVersion: 1,
        organizationId: ORG,
        actor: { sub: userId, sub_type: 'user' },
        payload: {
          userId,
          clientId: 'iris',
          method: 'password',
          provider: null,
        },
      }),
      expect.objectContaining({
        eventType: 'sign-in.succeeded',
        organizationId: ORG,
        payload: expect.objectContaining({ method: 'session' }),
      }),
    ]);

    // Not recorded: an unknown login, an organization the account isn't a
    // member of, and the platform resource.
    await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      login: 'nobody@example.com',
      password: 'not the password',
    });
    await authorize({
      resource: `urn:aether-os:org:${OTHER_ORG}`,
      password: 'not the password',
    });
    await authorize({ password: 'not the password' });
    // Recorded: a wrong password for a member of the organization asked for.
    const failed = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      password: 'not the password',
    });
    expect(failed.res.status).toBe(401);

    await eventually(3);
    await new Promise((resolve) => setTimeout(resolve, 200));
    events = await signInEvents();
    expect(events).toHaveLength(3);
    expect(events[2]).toMatchObject({
      eventType: 'sign-in.failed',
      organizationId: ORG,
      actor: null,
      payload: {
        userId,
        clientId: 'iris',
        method: 'password',
        provider: null,
        reason: 'invalid_credentials',
      },
    });
    // IDs only: never the login or the email address.
    expect(JSON.stringify(events)).not.toMatch(/ada@example\.com/i);
  });

  it('signs the Android app in as a native client, with a refresh token and no secret', async () => {
    polis.addMember(userId, ORG, ['member']);
    const client = {
      id: 'aether-android',
      redirectUri: 'dev.aetheros.app:/oauth/callback',
    };
    const { callback, verifier } = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      client,
    });
    const code = callback!.searchParams.get('code')!;
    const res = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: client.redirectUri,
        client_id: client.id,
        code_verifier: verifier,
      })
      .expect(200);
    const tokens = res.body as { access_token: string; refresh_token: string };
    expect(tokens.refresh_token).toBeTruthy();
    expect(await verify(tokens.access_token)).toMatchObject({
      sub: userId,
      org_id: ORG,
      client_id: 'aether-android',
    });

    // Refreshed with the client's id alone, rotated on use.
    const refreshed = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: client.id,
        resource: `urn:aether-os:org:${ORG}`,
      })
      .expect(200);
    const next = refreshed.body as { refresh_token: string };
    expect(next.refresh_token).toBeTruthy();
    expect(next.refresh_token).not.toBe(tokens.refresh_token);

    // The App Link works too; a redirect it doesn't have is refused.
    const link = await authorize({
      resource: `urn:aether-os:org:${ORG}`,
      client: {
        id: client.id,
        redirectUri: 'https://app.example.org/app/oauth/callback',
      },
    });
    expect(link.callback!.searchParams.get('code')).toBeTruthy();
    await request(app.getHttpServer())
      .get(
        `/oidc/auth?${new URLSearchParams({
          client_id: client.id,
          response_type: 'code',
          redirect_uri: 'com.evil.app:/oauth/callback',
          scope: 'openid',
          code_challenge: 'x'.repeat(43),
          code_challenge_method: 'S256',
        })}`,
      )
      .expect(400);
  });

  it('requires PKCE', async () => {
    const res = await request(app.getHttpServer())
      .get('/oidc/auth')
      .query({
        client_id: 'iris',
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        scope: 'openid api',
      })
      .expect(303);
    expect(new URL(res.headers.location).searchParams.get('error')).toBe(
      'invalid_request',
    );
  });

  it('issues platform services their own tokens with client credentials', async () => {
    const token = (scope: string) =>
      request(app.getHttpServer())
        .post('/oidc/token')
        .auth('hephaestus', 'hephaestus-test-secret')
        .type('form')
        .send({ grant_type: 'client_credentials', scope });

    const res = await token('platform:read').expect(200);
    const claims = await verify(
      (res.body as { access_token: string }).access_token,
    );
    expect(claims).toMatchObject({
      sub: 'hephaestus',
      sub_type: 'service',
      scope: 'platform:read',
    });
    expect(claims).not.toHaveProperty('org_id');

    // Only the platform permissions the client was given: others are dropped.
    const more = await token('platform:read platform:manage');
    const granted = await verify(
      (more.body as { access_token: string }).access_token,
    );
    expect(granted.scope).toBe('platform:read');
  });

  it('asks to confirm signing out, on its own page', async () => {
    // Signed in at Pistis (its session cookie is in the agent).
    const { agent } = await authorize({});
    const res = await agent
      .get('/oidc/session/end')
      .query({
        client_id: 'iris',
        post_logout_redirect_uri: 'http://localhost:3000/',
      })
      .expect(200);
    expect(res.text).toContain('Sign out of Aether-os?');
    expect(res.text).toContain('id="op.logoutForm"');
    // No external assets (fonts, scripts) on Pistis's pages.
    expect(res.text).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|localhost)/);
  });
});
