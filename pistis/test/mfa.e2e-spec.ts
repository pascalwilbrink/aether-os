import { createHash, randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { decodeJwt } from 'jose';
import { vi } from 'vitest';

import { AccountsService, UsersService } from '@pistis/users';

import { hotp, totpStep } from '../libs/users/src/mfa/totp.js';
import {
  CapturedEmails,
  createApp,
  operatorAgent,
  readerAgent,
  type RateLimitSettings,
} from './app.js';
import { FakePolisDirectory } from './fake-polis-directory.js';
import { passkeyOfferIn, SoftAuthenticator } from './soft-authenticator.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const REDIRECT_URI = 'http://localhost:3000/auth/callback';
const LOGIN = 'ada';
const PASSWORD = 'correct horse battery';

type Agent = ReturnType<typeof request.agent>;

const path = (location: string) => {
  const url = new URL(location, 'http://127.0.0.1');
  return url.pathname + url.search;
};

/** Pistis's pages' origin in the tests (`PISTIS_ISSUER`, `test/setup.ts`). */
const ORIGIN = 'http://127.0.0.1';

const csrfOf = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)![1];

/** RFC 4648 base32, as the setup page shows the key (spaces allowed). */
function base32Decode(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of text.replace(/\s+/g, '')) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** The code an app with `secret` shows `stepsAhead` steps from now. */
const codeFor = (secret: Buffer, stepsAhead = 0) =>
  hotp(secret, totpStep(Date.now()) + stepsAhead);

describe('second factors (e2e)', () => {
  let polis: FakePolisDirectory;
  let emails: CapturedEmails;
  let app: INestApplication<App>;
  let userId: string;

  async function start(rateLimits?: RateLimitSettings) {
    polis = new FakePolisDirectory().addOrganization(ORG);
    emails = new CapturedEmails();
    app = await createApp(polis, { emails, rateLimits });
    userId = (
      await app.get(AccountsService).createUser({
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: { login: LOGIN, password: PASSWORD },
      })
    ).id;
    polis.addMember(userId, ORG, ['member']);
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  /** Signs in to the Security page with the password (and `code`, when asked). */
  async function securitySession(code?: () => string): Promise<Agent> {
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post('/account/security/login')
      .type('form')
      .send({ login: LOGIN, password: PASSWORD });
    if (res.status === 200) {
      expect(res.text).toContain('Confirm it&apos;s you');
      await agent
        .post('/account/security/second-factor')
        .type('form')
        .send({ csrf: csrfOf(res.text), code: code!() })
        .expect(303);
    } else {
      expect(res.status).toBe(303);
    }
    return agent;
  }

  /** Adds an authenticator app on the Security page: its secret and the recovery codes shown. */
  async function addApp(agent: Agent, name = 'Phone') {
    const page = await agent.get('/account/security').expect(200);
    const setup = await agent
      .post('/account/security/totp')
      .type('form')
      .send({ csrf: csrfOf(page.text), name })
      .expect(200);
    expect(setup.text).toContain('<svg');
    const secret = base32Decode(
      /Key: <code>([A-Z2-7 ]+)<\/code>/.exec(setup.text)![1],
    );
    const action = /action="(\/account\/security\/totp\/[^"]+\/confirm)"/.exec(
      setup.text,
    )![1];
    const confirmed = await agent
      .post(action)
      .type('form')
      .send({ csrf: csrfOf(setup.text), code: codeFor(secret) })
      .expect(200);
    const codes = [
      ...confirmed.text.matchAll(/<li>([A-Z2-9]{5}-[A-Z2-9]{5})<\/li>/g),
    ].map((match) => match[1]);
    return { secret, codes };
  }

  /** Iris's authorization code flow up to the password; the interaction's path. */
  async function signIn(
    agent: Agent,
    options: { maxAge?: number; password?: boolean } = {},
  ) {
    const verifier = randomBytes(32).toString('base64url');
    const params = new URLSearchParams({
      client_id: 'iris',
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: 'openid profile email api offline_access',
      prompt: 'consent',
      state: 'state-1',
      resource: `urn:aether-os:org:${ORG}`,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(options.maxAge === undefined
        ? {}
        : { max_age: String(options.maxAge) }),
    });
    const res = await agent.get(`/oidc/auth?${params}`).expect(303);
    const interaction = path(res.headers.location);
    if (options.password === false) {
      return { interaction, login: await agent.get(interaction), verifier };
    }
    const login = await agent
      .post(`${interaction}/login`)
      .type('form')
      .send({ login: LOGIN, password: PASSWORD });
    return { interaction, login, verifier };
  }

  /** The tokens for a code, as Iris redeems it. */
  async function exchange(code: string, verifier: string) {
    const res = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: 'iris',
        code_verifier: verifier,
      })
      .expect(200);
    return res.body as { access_token: string; refresh_token: string };
  }

  /** Follows redirects to the client's redirect URI: the code it got. */
  async function finish(agent: Agent, res: request.Response) {
    for (let hops = 0; hops < 6; hops++) {
      const location: string = res.headers.location;
      if (location.startsWith(REDIRECT_URI)) {
        return new URL(location).searchParams.get('code');
      }
      res = await agent.get(path(location)).expect(303);
    }
    throw new Error('Too many redirects');
  }

  const userEvents = async () =>
    (
      await app.get(DataSource).query<
        {
          message: {
            eventType: string;
            aggregateId: string;
            payload: Record<string, unknown>;
          };
        }[]
      >('SELECT message FROM outbox ORDER BY created_at, id')
    ).map((row) => row.message);

  it('adds an authenticator app: MFA on, recovery codes shown once, the person emailed, the secret sealed', async () => {
    await start();
    const agent = await securitySession();
    const { secret, codes } = await addApp(agent);

    expect(codes).toHaveLength(10);
    const user = await app.get(UsersService).findById(userId);
    expect(user.mfaEnabled).toBe(true);
    const updated = (await userEvents()).filter(
      (event) =>
        event.aggregateId === userId && event.eventType === 'user.updated',
    );
    expect(updated.at(-1)?.payload).toMatchObject({ mfaEnabled: true });
    expect(emails.sent.map((email) => email.subject)).toContain(
      'A second factor was added to your Aether-os account',
    );

    const [row] = await app
      .get(DataSource)
      .query<{ secret_ciphertext: string; key_id: string }[]>(
        'SELECT secret_ciphertext, key_id FROM user_factors',
      );
    expect(row.secret_ciphertext).not.toContain(secret.toString('base64url'));
    expect(row.key_id).toMatch(/^[0-9a-f]{16}$/);

    // The Security page lists it; the codes aren't shown again.
    const page = await agent.get('/account/security').expect(200);
    expect(page.text).toContain('<strong>Phone</strong>');
    expect(page.text).toContain('10 of 10 left');
    expect(page.text).not.toContain(codes[0]);
  });

  it('asks for the code after the password, and never takes a code twice', async () => {
    await start();
    const { secret } = await addApp(await securitySession());
    // The Security page's sign-in used the current step; sign in with the next.
    const browser = request.agent(app.getHttpServer());
    const { interaction, login } = await signIn(browser);
    expect(login.status).toBe(200);
    expect(login.text).toContain('Enter the 6-digit code');
    // Reloading the interaction shows the code step again, not the password.
    expect((await browser.get(interaction).expect(200)).text).toContain(
      'Enter the 6-digit code',
    );

    const wrong = await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code: '000000' === codeFor(secret, 1) ? '111111' : '000000' });
    expect(wrong.status).toBe(401);
    expect(wrong.text).toContain('That code didn&#39;t work');

    const code = codeFor(secret, 1);
    const right = await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code })
      .expect(303);
    expect(await finish(browser, right)).toBeTruthy();

    // The same code in another browser: used already.
    const other = request.agent(app.getHttpServer());
    const again = await signIn(other);
    await other
      .post(`${again.interaction}/second-factor`)
      .type('form')
      .send({ code })
      .expect(401);

    // The wrong code was recorded for the organization's audit log.
    for (let attempt = 0; attempt < 50; attempt++) {
      if (
        (await userEvents()).some(
          (event) => event.eventType === 'sign-in.failed',
        )
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const failed = (await userEvents()).filter(
      (event) => event.eventType === 'sign-in.failed',
    );
    expect(failed[0]?.payload).toMatchObject({
      userId,
      method: 'password',
      reason: 'invalid_second_factor',
    });
  });

  it('puts when and how the person signed in on their tokens, and asks again past max_age', async () => {
    await start();
    const signedIn = Math.floor(Date.now() / 1000);

    // A password alone.
    const before = request.agent(app.getHttpServer());
    const first = await signIn(before);
    const firstCode = await finish(before, first.login);
    const plain = decodeJwt(
      (await exchange(firstCode!, first.verifier)).access_token,
    );
    expect(plain.amr).toEqual(['pwd']);
    expect(plain.auth_time).toBeGreaterThanOrEqual(signedIn);

    // With an app: the code too, kept through a refresh.
    const { secret } = await addApp(await securitySession());
    const browser = request.agent(app.getHttpServer());
    const second = await signIn(browser);
    const done = await browser
      .post(`${second.interaction}/second-factor`)
      .type('form')
      .send({ code: codeFor(secret, 1) })
      .expect(303);
    const tokens = await exchange(
      (await finish(browser, done))!,
      second.verifier,
    );
    const strong = decodeJwt(tokens.access_token);
    expect(strong.amr).toEqual(['pwd', 'otp', 'mfa']);
    const refreshed = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: 'iris',
      })
      .expect(200);
    const again = decodeJwt(
      (refreshed.body as { access_token: string }).access_token,
    );
    expect(again.auth_time).toBe(strong.auth_time);
    expect(again.amr).toEqual(['pwd', 'otp', 'mfa']);

    // Pistis's session signs them in again without a page...
    const quiet = await signIn(browser, { password: false });
    expect(quiet.login.status).toBe(303);
    // ...unless the app asks for a sign-in newer than its own.
    const fresh = await signIn(browser, { maxAge: 0, password: false });
    expect(fresh.login.status).toBe(200);
    expect(fresh.login.text).toContain('name="password"');
  });

  it('signs in with a recovery code once, and tells the person', async () => {
    await start();
    const { codes } = await addApp(await securitySession());
    const browser = request.agent(app.getHttpServer());
    const { interaction } = await signIn(browser);
    const res = await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code: codes[3].toLowerCase().replace('-', ' ') })
      .expect(303);
    expect(await finish(browser, res)).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(emails.sent.at(-1)?.subject).toBe(
      'A recovery code was used to sign in to your Aether-os account',
    );
    expect(emails.sent.at(-1)?.text).toContain('You have 9 left');

    const other = request.agent(app.getHttpServer());
    const again = await signIn(other);
    await other
      .post(`${again.interaction}/second-factor`)
      .type('form')
      .send({ code: codes[3] })
      .expect(401);
  });

  it('ends the pending sign-in after too many wrong codes, and refuses the password step until the window passes', async () => {
    await start({ SECOND_FACTOR_FAILURES_PER_USER: 2 });
    const { secret } = await addApp(await securitySession());
    const wrong = codeFor(secret, 1) === '000000' ? '111111' : '000000';
    const browser = request.agent(app.getHttpServer());
    const { interaction } = await signIn(browser);
    await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code: wrong })
      .expect(401);
    const last = await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code: wrong })
      .expect(429);
    expect(last.text).toContain('Too many wrong codes');
    // The pending sign-in is gone: the right code doesn't help now.
    await browser
      .post(`${interaction}/second-factor`)
      .type('form')
      .send({ code: codeFor(secret, 1) })
      .expect(400);
    // And the password again doesn't buy more guesses.
    const again = await signIn(request.agent(app.getHttpServer()));
    expect(again.login.status).toBe(429);
  });

  /** Adds a passkey on the Security page; the page after it. */
  async function addPasskey(
    agent: Agent,
    authenticator: SoftAuthenticator,
    name = 'YubiKey',
  ) {
    const page = await agent.get('/account/security').expect(200);
    const setup = await agent
      .post('/account/security/passkeys')
      .type('form')
      .send({ csrf: csrfOf(page.text), name })
      .expect(200);
    const offer = passkeyOfferIn(setup.text);
    expect(offer.action).toBe('/account/security/passkeys/confirm');
    const form = {
      csrf: csrfOf(setup.text),
      name,
      challengeId: offer.challengeId,
      credential: JSON.stringify(authenticator.create(offer.options as never)),
    };
    const added = await agent.post(offer.action).type('form').send(form);
    return { added, form };
  }

  /** Signs in as Iris does, answering the second factor with `authenticator`. */
  async function signInWithPasskey(
    authenticator: SoftAuthenticator,
    origin = ORIGIN,
  ) {
    const browser = request.agent(app.getHttpServer());
    const started = await signIn(browser);
    expect(started.login.status).toBe(200);
    const offer = passkeyOfferIn(started.login.text);
    expect(offer.action).toBe(`${started.interaction}/second-factor`);
    const answer = await browser
      .post(offer.action)
      .type('form')
      .send({
        challengeId: offer.challengeId,
        credential: JSON.stringify(
          authenticator.get(offer.options as never, origin),
        ),
      });
    return { browser, started, offer, answer };
  }

  it('adds a security key, signs in with it (hwk), and refuses a cloned one', async () => {
    await start();
    const key = new SoftAuthenticator(ORIGIN);
    const agent = await securitySession();
    const { added, form } = await addPasskey(agent, key);
    // The first factor: MFA is on, the recovery codes shown once.
    expect(added.status).toBe(200);
    expect(added.text).toContain('Your recovery codes');
    expect((await app.get(UsersService).findById(userId)).mfaEnabled).toBe(
      true,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(emails.sent.some((email) => email.text.includes('YubiKey'))).toBe(
      true,
    );

    // Its challenge worked once.
    const again = await agent
      .post('/account/security/passkeys/confirm')
      .type('form')
      .send(form);
    expect(again.status).not.toBe(200);

    // Signing in: the key's answer finishes it, with hwk.
    const first = await signInWithPasskey(key);
    expect(first.answer.status).toBe(303);
    const tokens = await exchange(
      (await finish(first.browser, first.answer))!,
      first.started.verifier,
    );
    expect(decodeJwt(tokens.access_token).amr).toEqual(['pwd', 'hwk', 'mfa']);

    // A copy of the key (its counter behind) and another origin are refused.
    key.counter = 0;
    const cloned = await signInWithPasskey(key);
    expect(cloned.answer.status).toBe(401);
    expect(cloned.answer.text).toContain('That passkey didn');
    key.counter = 10;
    const phished = await signInWithPasskey(key, 'https://pistis.example.org');
    expect(phished.answer.status).toBe(401);
    const counted = await app
      .get(DataSource)
      .query<{ sign_count: string; backed_up: boolean }[]>(
        'SELECT sign_count, backed_up FROM user_factors',
      );
    expect(counted).toEqual([{ sign_count: '1', backed_up: false }]);

    // The challenge of a page is used once, whatever the answer.
    const used = await first.browser
      .post(first.offer.action)
      .type('form')
      .send({
        challengeId: first.offer.challengeId,
        credential: JSON.stringify(key.get(first.offer.options as never)),
      });
    expect(used.status).not.toBe(303);
  });

  it('signs in with a synced passkey (swk) beside an app, and on the Security page', async () => {
    await start();
    const { secret } = await addApp(await securitySession());
    const passkey = new SoftAuthenticator(ORIGIN, true);
    const { added } = await addPasskey(
      await securitySession(() => codeFor(secret, 1)),
      passkey,
      'Laptop',
    );
    expect(added.status).toBe(200);
    expect(added.text).toContain('The passkey is added.');
    expect(added.text).toContain('Passkey (synced)');

    const signedIn = await signInWithPasskey(passkey);
    expect(signedIn.answer.status).toBe(303);
    const tokens = await exchange(
      (await finish(signedIn.browser, signedIn.answer))!,
      signedIn.started.verifier,
    );
    expect(decodeJwt(tokens.access_token).amr).toEqual(['pwd', 'swk', 'mfa']);
    // A synced passkey keeps no counter: again is fine.
    expect((await signInWithPasskey(passkey)).answer.status).toBe(303);

    // The Security page's own sign-in takes it too.
    const agent = request.agent(app.getHttpServer());
    const codePage = await agent
      .post('/account/security/login')
      .type('form')
      .send({ login: LOGIN, password: PASSWORD })
      .expect(200);
    const offer = passkeyOfferIn(codePage.text);
    await agent
      .post(offer.action)
      .type('form')
      .send({
        csrf: csrfOf(codePage.text),
        challengeId: offer.challengeId,
        credential: JSON.stringify(passkey.get(offer.options as never)),
      })
      .expect(303);
    const dashboard = await agent.get('/account/security').expect(200);
    expect(dashboard.text).toContain('Laptop');

    // The operator sees both; removing the passkey leaves the app.
    const listed = await (
      await operatorAgent(app)
    )
      .get(`/v1/users/${userId}/factors`)
      .expect(200);
    expect(listed.body.items).toEqual([
      expect.objectContaining({ kind: 'totp', backedUp: null }),
      expect.objectContaining({
        kind: 'webauthn',
        name: 'Laptop',
        backedUp: true,
      }),
    ]);
    const passkeyId = listed.body.items[1].id as string;
    await agent
      .post(`/account/security/factors/${passkeyId}/remove`)
      .type('form')
      .send({ csrf: csrfOf(dashboard.text) })
      .expect(200);
    expect((await app.get(UsersService).findById(userId)).mfaEnabled).toBe(
      true,
    );
    // No passkey left: the sign-in offers none.
    const browser = request.agent(app.getHttpServer());
    const plain = await signIn(browser);
    expect(plain.login.status).toBe(200);
    expect(plain.login.text).not.toContain('passkey-options');
  });

  it('needs a recent sign-in for changes, and turns MFA off with the last app', async () => {
    await start();
    const agent = await securitySession();
    const { secret } = await addApp(agent);
    const page = await agent.get('/account/security').expect(200);
    const remove =
      /action="(\/account\/security\/factors\/[^"]+\/remove)"/.exec(
        page.text,
      )![1];

    // Six minutes later the session still shows the page, but changes nothing.
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 6 * 60_000);
    const stale = await agent
      .post(remove)
      .type('form')
      .send({ csrf: csrfOf(page.text) })
      .expect(401);
    expect(stale.text).toContain('Sign in again to make changes.');
    vi.restoreAllMocks();

    const fresh = await securitySession(() => codeFor(secret, 1));
    const current = await fresh.get('/account/security').expect(200);
    const removed = await fresh
      .post(remove)
      .type('form')
      .send({ csrf: csrfOf(current.text) })
      .expect(200);
    expect(removed.text).toContain(
      'Off: signing in asks for your password only',
    );
    expect((await app.get(UsersService).findById(userId)).mfaEnabled).toBe(
      false,
    );
    const recovery = await app
      .get(DataSource)
      .query<{ count: string }[]>('SELECT count(*) FROM recovery_codes');
    expect(Number(recovery[0].count)).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(emails.sent.at(-1)?.subject).toBe(
      'A second factor was removed from your Aether-os account',
    );

    // The password alone signs in again.
    const browser = request.agent(app.getHttpServer());
    const { login } = await signIn(browser);
    expect(login.status).toBe(303);
  });

  it('refuses forms without the session’s csrf value', async () => {
    await start();
    const agent = await securitySession();
    await agent
      .post('/account/security/totp')
      .type('form')
      .send({ csrf: 'forged', name: 'Phone' })
      .expect(403);
  });

  it("lets the operator see and reset a person's factors", async () => {
    await start();
    await addApp(await securitySession());

    const listed = await (
      await readerAgent(app)
    )
      .get(`/v1/users/${userId}/factors`)
      .expect(200);
    expect(listed.body).toMatchObject({
      mfaEnabled: true,
      recoveryCodesLeft: 10,
      items: [{ kind: 'totp', name: 'Phone', lastUsedAt: expect.any(String) }],
    });
    expect(JSON.stringify(listed.body)).not.toMatch(/secret|ciphertext/i);

    await (
      await readerAgent(app)
    )
      .post(`/v1/users/${userId}/factors/reset`)
      .expect(403);
    const reset = await (
      await operatorAgent(app)
    )
      .post(`/v1/users/${userId}/factors/reset`)
      .expect(200);
    expect(reset.body).toMatchObject({ id: userId, mfaEnabled: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(emails.sent.at(-1)?.subject).toBe(
      "Your Aether-os account's second factors were removed",
    );
    const { login } = await signIn(request.agent(app.getHttpServer()));
    expect(login.status).toBe(303);
  });

  it('asks for the code before erasing an account that has one', async () => {
    await start();
    const { secret } = await addApp(await securitySession());
    polis.removeMember(userId, ORG);
    const form = {
      login: LOGIN,
      password: PASSWORD,
      confirm: 'ada@example.com',
    };
    const withoutCode = await request(app.getHttpServer())
      .post('/account/delete')
      .type('form')
      .send(form)
      .expect(401);
    expect(withoutCode.text).toContain(
      'Enter the code from your authenticator app',
    );
    expect((await app.get(UsersService).findById(userId)).status).toBe(
      'active',
    );

    await request(app.getHttpServer())
      .post('/account/delete')
      .type('form')
      .send({ ...form, code: codeFor(secret, 1) })
      .expect(200);
    const rows = await app
      .get(DataSource)
      .query<{ count: string }[]>('SELECT count(*) FROM user_factors');
    expect(Number(rows[0].count)).toBe(0);
  });

  it('has a member of an organization requiring it set up an app while signing in', async () => {
    await start();
    polis.requireMfa(ORG, 'everyone');
    const agent = request.agent(app.getHttpServer());
    const { interaction, login, verifier } = await signIn(agent);
    expect(login.status).toBe(200);
    expect(login.text).toContain('Set up two-step sign-in');
    expect(login.text).toContain('id="passkey-options"');
    // Nothing to finish with yet.
    await agent
      .post(`${interaction}/setup/done`)
      .expect(303)
      .expect('location', interaction);

    const setup = await agent.post(`${interaction}/setup/totp`).expect(200);
    const secret = base32Decode(
      /Key: <code>([A-Z2-7 ]+)<\/code>/.exec(setup.text)![1],
    );
    const action =
      /action="(\/interaction\/[^"]+\/setup\/totp\/[^"]+\/confirm)"/.exec(
        setup.text,
      )![1];
    await agent
      .post(action)
      .type('form')
      .send({ code: codeFor(secret, 10) })
      .expect(400);
    const confirmed = await agent
      .post(action)
      .type('form')
      .send({ code: codeFor(secret) })
      .expect(200);
    expect([
      ...confirmed.text.matchAll(/<li>([A-Z2-9]{5}-[A-Z2-9]{5})<\/li>/g),
    ]).toHaveLength(10);
    // Back on the interaction's page: on, codes not shown again.
    const again = await agent.get(interaction).expect(200);
    expect(again.text).toContain('Two-step sign-in is on');
    expect(again.text).not.toMatch(/<li>[A-Z2-9]{5}-/);

    const done = await agent.post(`${interaction}/setup/done`).expect(303);
    const tokens = await exchange((await finish(agent, done))!, verifier);
    expect(decodeJwt(tokens.access_token).amr).toEqual(['pwd', 'otp', 'mfa']);
    expect((await app.get(UsersService).findById(userId)).mfaEnabled).toBe(
      true,
    );
  });

  it('adds a passkey while signing in, and asks for it next time', async () => {
    await start();
    polis.addMember(userId, ORG, ['admin']).requireMfa(ORG, 'admins');
    const key = new SoftAuthenticator(ORIGIN);
    const agent = request.agent(app.getHttpServer());
    const { login, verifier } = await signIn(agent);
    const offer = passkeyOfferIn(login.text);
    expect(offer.action).toMatch(/\/setup\/passkey$/);
    const added = await agent
      .post(offer.action)
      .type('form')
      .send({
        challengeId: offer.challengeId,
        credential: JSON.stringify(key.create(offer.options)),
      })
      .expect(200);
    const next = /action="([^"]+\/setup\/done)"/.exec(added.text)![1];
    const done = await agent.post(next).expect(303);
    const tokens = await exchange((await finish(agent, done))!, verifier);
    expect(decodeJwt(tokens.access_token).amr).toEqual(['pwd', 'hwk', 'mfa']);

    // Next time: the passkey, as for anyone with a factor.
    const browser = request.agent(app.getHttpServer());
    const second = await signIn(browser);
    expect(second.login.text).toContain('Confirm it&apos;s you');
  });

  it('refuses refreshes once the organization requires it, and has the session sign in again', async () => {
    await start();
    const agent = request.agent(app.getHttpServer());
    const first = await signIn(agent);
    const tokens = await exchange(
      (await finish(agent, first.login))!,
      first.verifier,
    );
    const refresh = (refreshToken: string) =>
      request(app.getHttpServer()).post('/oidc/token').type('form').send({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: 'iris',
      });

    // Owners and admins only: a member keeps refreshing.
    polis.requireMfa(ORG, 'admins');
    const kept = await refresh(tokens.refresh_token).expect(200);
    polis.addMember(userId, ORG, ['owner']);
    const refused = await refresh(
      (kept.body as { refresh_token: string }).refresh_token,
    ).expect(400);
    expect(refused.body.error).toBe('invalid_grant');

    // Pistis's session without a second factor: asked again, then set one up.
    const again = await signIn(agent, { password: false });
    expect(again.login.status).toBe(200);
    expect(again.login.text).toContain('this needs two-step sign-in');
    const login = await agent
      .post(`${again.interaction}/login`)
      .type('form')
      .send({ login: LOGIN, password: PASSWORD })
      .expect(200);
    expect(login.text).toContain('Set up two-step sign-in');
  });

  it('signs in with a passkey alone, as two factors, and refuses what it should', async () => {
    await start();
    // An organization requiring a second factor: the passkey meets it.
    polis.requireMfa(ORG, 'everyone');
    const key = new SoftAuthenticator(ORIGIN, true);
    await addPasskey(await securitySession(), key);

    /** Opens "Sign in with a passkey" in a new interaction: its page and offer. */
    const passkeyPage = async (browser: Agent) => {
      const started = await signIn(browser, { password: false });
      expect(started.login.text).toContain(
        `href="${started.interaction}/passkey">Sign in with a passkey</a>`,
      );
      const page = await browser
        .get(`${started.interaction}/passkey`)
        .expect(200);
      return { started, offer: passkeyOfferIn(page.text) };
    };
    const answer = (browser: Agent, offer: ReturnType<typeof passkeyOfferIn>) =>
      browser
        .post(offer.action)
        .type('form')
        .send({
          challengeId: offer.challengeId,
          credential: JSON.stringify(key.get(offer.options)),
        });

    const browser = request.agent(app.getHttpServer());
    const { started, offer } = await passkeyPage(browser);
    // No account listed: the authenticator offers its own passkeys.
    expect(offer.options).toMatchObject({ userVerification: 'required' });
    expect(
      (offer.options as { allowCredentials?: unknown[] }).allowCredentials ??
        [],
    ).toEqual([]);
    const done = await answer(browser, offer).expect(303);
    const claims = decodeJwt(
      (await exchange((await finish(browser, done))!, started.verifier))
        .access_token,
    );
    expect(claims.sub).toBe(userId);
    expect(claims.amr).toEqual(['swk', 'mfa']);
    const recorded = await app
      .get(DataSource)
      .query<{ message: { payload: { method: string } } }[]>(
        `SELECT message FROM outbox WHERE message->>'eventType' = 'sign-in.succeeded'`,
      );
    expect(recorded.map((row) => row.message.payload.method)).toContain(
      'passkey',
    );

    // Its challenge worked once (the interaction is over), and only in its own interaction.
    expect([400, 401]).toContain((await answer(browser, offer)).status);
    const other = request.agent(app.getHttpServer());
    const elsewhere = await passkeyPage(other);
    const foreign = await other
      .post(elsewhere.offer.action)
      .type('form')
      .send({
        challengeId: offer.challengeId,
        credential: JSON.stringify(key.get(offer.options)),
      });
    expect(foreign.status).toBe(401);
    expect(foreign.text).toContain('That passkey didn');

    // The device must check it's the person.
    key.verifiesUser = false;
    const third = request.agent(app.getHttpServer());
    const page = await passkeyPage(third);
    expect((await answer(third, page.offer)).status).toBe(401);
    key.verifiesUser = true;

    // A user handle naming someone else is refused.
    const handle = key.userHandle;
    key.userHandle = Buffer.from(
      '0193a1b2-0000-7000-8000-000000000000',
    ).toString('base64url');
    const fourth = request.agent(app.getHttpServer());
    const forged = await passkeyPage(fourth);
    expect((await answer(fourth, forged.offer)).status).toBe(401);
    key.userHandle = handle;

    // A disabled account doesn't sign in.
    await app.get(UsersService).disable(userId);
    const fifth = request.agent(app.getHttpServer());
    const disabled = await passkeyPage(fifth);
    const refused = await answer(fifth, disabled.offer);
    expect(refused.status).toBe(401);
    expect(refused.text).toContain('This account is disabled.');
  });
});
