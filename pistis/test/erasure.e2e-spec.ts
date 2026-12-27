import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { createApp, MISSING_ID, operatorAgent } from './app.js';
import { FakePolisDirectory } from './fake-polis-directory.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const PASSWORD = 'correct horse battery staple';

describe('Erasing accounts (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolisDirectory;
  let operator: Awaited<ReturnType<typeof operatorAgent>>;

  beforeEach(async () => {
    polis = new FakePolisDirectory().addOrganization(ORG);
    app = await createApp(polis);
    operator = await operatorAgent(app);
  });

  afterEach(async () => {
    await app.close();
  });

  const db = () => app.get(DataSource);

  async function createUser(login = 'ada@example.com') {
    const res = await operator
      .post('/v1/users')
      .send({
        displayName: 'Ada',
        email: 'ada@example.com',
        password: { login, password: PASSWORD },
      })
      .expect(201);
    return res.body as { id: string };
  }

  /** A session, a grant and a refresh token of the user, as oidc-provider keeps them. */
  async function seedSessions(userId: string) {
    for (const [kind, id] of [
      ['Session', 's1'],
      ['Grant', 'g1'],
      ['RefreshToken', 'r1'],
    ]) {
      await db().query(
        `INSERT INTO oidc_payloads (kind, id, payload, grant_id) VALUES ($1, $2, $3, 'g1')`,
        [kind, id, { accountId: userId }],
      );
    }
    await db().query(
      `INSERT INTO oidc_payloads (kind, id, payload) VALUES ('Session', 'other', $1)`,
      [{ accountId: MISSING_ID }],
    );
  }

  const deletedEvents = async () =>
    (
      await db().query<{ message: { eventType: string; payload: unknown } }[]>(
        `SELECT message FROM outbox WHERE message->>'eventType' = 'user.deleted'`,
      )
    ).map(({ message }) => message.payload);

  it('erases an account for the operator, keeping a tombstone', async () => {
    const user = await createUser();
    await seedSessions(user.id);

    await operator.delete(`/v1/users/${user.id}`).expect(204);

    const tombstone = await operator.get(`/v1/users/${user.id}`).expect(200);
    expect(tombstone.body).toMatchObject({
      id: user.id,
      displayName: '',
      email: null,
      status: 'deleted',
      version: 2,
    });
    expect(
      await db().query('SELECT count(*)::int AS n FROM user_providers'),
    ).toEqual([{ n: 0 }]);
    expect(
      await db().query('SELECT count(*)::int AS n FROM password_credentials'),
    ).toEqual([{ n: 0 }]);
    expect(await db().query('SELECT id FROM oidc_payloads')).toEqual([
      { id: 'other' },
    ]);
    expect(await deletedEvents()).toEqual([{ userId: user.id }]);

    // Again: nothing more. Changes to it: 404.
    await operator.delete(`/v1/users/${user.id}`).expect(204);
    expect(await deletedEvents()).toHaveLength(1);
    await operator.post(`/v1/users/${user.id}/enable`).expect(404);
    await operator.delete(`/v1/users/${MISSING_ID}`).expect(404);

    // Its login is free; signing in with it finds nobody.
    await createUser();
  });

  it("refuses while they're an organization's only owner", async () => {
    const user = await createUser();
    polis.addMember(user.id, ORG, ['owner']);

    const refused = await operator.delete(`/v1/users/${user.id}`).expect(409);
    expect(refused.body.code).toBe('SOLE_OWNER');
    expect(refused.body.detail).toContain(ORG);

    polis.addMember(MISSING_ID, ORG, ['owner']);
    await operator.delete(`/v1/users/${user.id}`).expect(204);
  });

  it('lets people erase their own account on its page', async () => {
    const user = await createUser();
    await seedSessions(user.id);
    const http = request(app.getHttpServer());

    const page = await http.get('/account/delete').expect(200);
    expect(page.text).toContain('Delete your account');

    const form = (fields: Record<string, string>) =>
      http
        .post('/account/delete')
        .type('form')
        .send({ login: 'ada@example.com', password: PASSWORD, ...fields });

    const wrong = await form({
      password: 'not the password',
      confirm: 'ada@example.com',
    }).expect(401);
    expect(wrong.text).toContain('The login or password is wrong.');
    const mismatch = await form({ confirm: 'someone@example.com' }).expect(400);
    expect(mismatch.text).toContain('your account&#39;s email address');

    polis.addMember(user.id, ORG, ['owner']);
    const owner = await form({ confirm: 'ADA@example.com' }).expect(409);
    expect(owner.text).toContain('the only owner of');
    polis.removeMember(user.id, ORG);

    const done = await form({ confirm: 'ADA@example.com' }).expect(200);
    expect(done.text).toContain('Your account is deleted');
    const tombstone = await operator.get(`/v1/users/${user.id}`).expect(200);
    expect(tombstone.body.status).toBe('deleted');
    expect(await db().query('SELECT id FROM oidc_payloads')).toEqual([
      { id: 'other' },
    ]);

    // The password is gone with the account.
    await form({ confirm: 'ada@example.com' }).expect(401);
  });
});
