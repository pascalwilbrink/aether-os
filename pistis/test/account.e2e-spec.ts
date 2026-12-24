import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import request from 'supertest';
import { DataSource } from 'typeorm';

import { AccountsService, UsersService } from '@pistis/users';

import { CapturedEmails, createApp, operatorAgent } from './app.js';

const ADA = {
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  password: { login: 'ada', password: 'correct horse battery' },
};

/** Whether Pistis now counts the user's address as verified. */
const verified = async (app: INestApplication<App>, userId: string) =>
  (await app.get(UsersService).findWithVerification(userId)).emailVerified;

/** The user events of `userId` in the outbox: whether each says it's verified. */
async function verifiedEvents(app: INestApplication<App>, userId: string) {
  const rows = await app.get(DataSource).query<
    {
      message: { aggregateId: string; payload: { emailVerified: boolean } };
    }[]
  >('SELECT message FROM outbox ORDER BY created_at, id');
  return rows
    .map((row) => row.message)
    .filter((message) => message.aggregateId === userId)
    .map((message) => message.payload.emailVerified);
}

describe('verifying addresses and resetting passwords', () => {
  let app: INestApplication<App>;
  let emails: CapturedEmails;
  let userId: string;

  beforeEach(async () => {
    emails = new CapturedEmails();
    app = await createApp(undefined, { emails });
    userId = (await app.get(AccountsService).createUser(ADA)).id;
  });

  afterEach(async () => {
    await app.close();
  });

  it('emails a new password user a link that verifies their address', async () => {
    expect(emails.sent).toHaveLength(1);
    expect(emails.sent[0]).toMatchObject({
      to: ADA.email,
      subject: 'Verify your email address for Aether-os',
    });
    const token = emails.lastToken();
    expect(await verified(app, userId)).toBe(false);

    // Opening the link only shows a button: nothing is used yet.
    const page = await request(app.getHttpServer())
      .get(`/account/verify-email/confirm?token=${token}`)
      .expect(200);
    expect(page.text).toContain('Verify it');
    expect(page.headers['referrer-policy']).toBe('no-referrer');
    expect(await verified(app, userId)).toBe(false);

    await request(app.getHttpServer())
      .post('/account/verify-email/confirm')
      .type('form')
      .send({ token })
      .expect(200);
    expect(await verified(app, userId)).toBe(true);
    // user.updated tells Polis, which grants waiting invitations.
    expect((await verifiedEvents(app, userId)).at(-1)).toBe(true);

    // Once only.
    await request(app.getHttpServer())
      .post('/account/verify-email/confirm')
      .type('form')
      .send({ token })
      .expect(410);
    // A sign-in keeps it verified.
    await app
      .get(AccountsService)
      .signInWithPassword('ada', ADA.password.password);
    expect(await verified(app, userId)).toBe(true);
  });

  it('stops a link working when the address changes, and sends one to the new address', async () => {
    const old = emails.lastToken();
    await (
      await operatorAgent(app)
    )
      .put(`/v1/users/${userId}`)
      .send({ displayName: ADA.displayName, email: 'ada@lovelace.example' })
      .expect(200);
    expect(emails.sent.at(-1)?.to).toBe('ada@lovelace.example');
    await request(app.getHttpServer())
      .post('/account/verify-email/confirm')
      .type('form')
      .send({ token: old })
      .expect(410);
    await request(app.getHttpServer())
      .post('/account/verify-email/confirm')
      .type('form')
      .send({ token: emails.lastToken() })
      .expect(200);
    expect(await verified(app, userId)).toBe(true);
  });

  it('sends another verification link on request, never saying which logins exist', async () => {
    const first = emails.lastToken();
    for (const login of ['ada', 'nobody']) {
      const page = await request(app.getHttpServer())
        .post('/account/verify-email')
        .type('form')
        .send({ login })
        .expect(200);
      expect(page.text).toContain('Check your email');
    }
    expect(emails.sent).toHaveLength(2);
    // The new link replaces the first.
    await request(app.getHttpServer())
      .get(`/account/verify-email/confirm?token=${first}`)
      .expect(410);
  });

  it('resets a password with an emailed link, which verifies the address too', async () => {
    await request(app.getHttpServer())
      .post('/account/forgot-password')
      .type('form')
      .send({ login: 'ADA ' })
      .expect(200);
    expect(emails.sent.at(-1)?.subject).toBe('Reset your Aether-os password');
    const token = emails.lastToken();

    const form = await request(app.getHttpServer())
      .get(`/account/reset-password?token=${token}`)
      .expect(200);
    expect(form.text).toContain('Choose a new password');

    // The two passwords must match, and be long enough; the link survives.
    await request(app.getHttpServer())
      .post('/account/reset-password')
      .type('form')
      .send({ token, password: 'a brand new password', confirm: 'other' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/account/reset-password')
      .type('form')
      .send({ token, password: 'short', confirm: 'short' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/account/reset-password')
      .type('form')
      .send({
        token,
        password: 'a brand new password',
        confirm: 'a brand new password',
      })
      .expect(200);
    const accounts = app.get(AccountsService);
    await expect(
      accounts.signInWithPassword('ada', ADA.password.password),
    ).rejects.toThrow();
    await expect(
      accounts.signInWithPassword('ada', 'a brand new password'),
    ).resolves.toMatchObject({ id: userId });
    expect(await verified(app, userId)).toBe(true);

    await request(app.getHttpServer())
      .post('/account/reset-password')
      .type('form')
      .send({
        token,
        password: 'yet another password',
        confirm: 'yet another password',
      })
      .expect(410);
  });

  it('answers an unknown login like a known one, and limits how often', async () => {
    const page = await request(app.getHttpServer())
      .post('/account/forgot-password')
      .type('form')
      .send({ login: 'nobody' })
      .expect(200);
    expect(page.text).toContain('Check your email');
    expect(emails.sent).toHaveLength(1); // only the verification at sign-up

    // Three per login and hour (ACCOUNT_EMAILS_PER_LOGIN).
    for (let i = 0; i < 3; i += 1) {
      await request(app.getHttpServer())
        .post('/account/forgot-password')
        .type('form')
        .send({ login: 'ada' })
        .expect(200);
    }
    const refused = await request(app.getHttpServer())
      .post('/account/forgot-password')
      .type('form')
      .send({ login: 'ada' })
      .expect(429);
    expect(refused.headers['retry-after']).toBeDefined();
  });

  it('answers the same when the email server is down, and tries again', async () => {
    emails.failing = true;
    const page = await request(app.getHttpServer())
      .post('/account/forgot-password')
      .type('form')
      .send({ login: 'ada' })
      .expect(200);
    expect(page.text).toContain('Check your email');
    expect(emails.attempts).toBe(2); // the sign-up's link, then this one's first try
    // The server is back before the next try (2 s later).
    emails.failing = false;
    await expect
      .poll(() => emails.sent.at(-1)?.subject, { timeout: 4000 })
      .toBe('Reset your Aether-os password');
  }, 15_000);

  it("refuses links that aren't ours, and only returns to sign-in pages", async () => {
    await request(app.getHttpServer())
      .get('/account/reset-password?token=nope')
      .expect(410);
    const page = await request(app.getHttpServer())
      .get('/account/forgot-password?return=https://evil.example')
      .expect(200);
    expect(page.text).not.toContain('evil.example');
  });
});
