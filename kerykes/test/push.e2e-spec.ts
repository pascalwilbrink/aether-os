import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@kerykes/core';
import { PushSubscriptionSweep } from '@kerykes/notifications';

import { asMember, asServiceAccount, createApp } from './app.js';
import type { FakeDirectory } from './fake-directory.js';
import { tokens } from './tokens.js';

const ADA = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const BEN = '0193a1b2-c3d4-7e5f-8a9b-0000000000b1';

describe('Push subscriptions (e2e)', () => {
  let app: INestApplication<App>;
  let directory: FakeDirectory;
  let organizationId: string;

  beforeEach(async () => {
    ({ app, directory } = await createApp());
    organizationId = uuidv7();
    directory.members.set(organizationId, [
      { membershipId: uuidv7(), sub: ADA, roles: ['owner'] },
      { membershipId: uuidv7(), sub: BEN, roles: ['member'] },
    ]);
  });

  afterEach(async () => {
    await app.close();
  });

  /** A person's own token, without an organization. */
  const as = async (sub: string) =>
    request
      .agent(app.getHttpServer())
      .set('authorization', `Bearer ${await tokens.user({ sub })}`);

  const body = (token: string, appVersion = '1.0.0') => ({
    platform: 'android',
    token,
    appVersion,
  });

  const rows = () =>
    app
      .get(DataSource)
      .query(
        'SELECT user_id, installation_id, token FROM push_subscriptions ORDER BY installation_id',
      ) as Promise<
      { user_id: string; installation_id: string; token: string }[]
    >;

  it("creates, replaces, lists and removes the caller's own, never showing the token", async () => {
    const ada = await as(ADA);
    const installation = uuidv7();
    const created = await ada
      .put(`/v1/push-subscriptions/${installation}`)
      .send(body('fcm-1'))
      .expect(201);
    expect(created.body).toEqual({
      installationId: installation,
      platform: 'android',
      appVersion: '1.0.0',
      createdAt: expect.any(String),
      lastSeenAt: expect.any(String),
    });

    const replaced = await ada
      .put(`/v1/push-subscriptions/${installation}`)
      .send(body('fcm-2', '1.1.0'))
      .expect(200);
    expect(replaced.body).toMatchObject({
      appVersion: '1.1.0',
      createdAt: created.body.createdAt,
    });
    expect(replaced.body.lastSeenAt >= created.body.lastSeenAt).toBe(true);
    expect(JSON.stringify(replaced.body)).not.toContain('fcm-2');

    // An organization's token works as well.
    const second = uuidv7();
    await (
      await asMember(app, organizationId, ['owner'], { sub: ADA })
    )
      .put(`/v1/push-subscriptions/${second}`)
      .send(body('fcm-3'))
      .expect(201);
    const list = await ada.get('/v1/push-subscriptions?limit=1').expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].installationId).toBe(second);
    const next = await ada
      .get(`/v1/push-subscriptions?cursor=${list.body.nextCursor}`)
      .expect(200);
    expect(next.body).toMatchObject({
      items: [{ installationId: installation }],
      nextCursor: null,
    });

    // Ben sees none of them, and can't remove Ada's.
    expect(
      (await (await as(BEN)).get('/v1/push-subscriptions').expect(200)).body
        .items,
    ).toEqual([]);
    await (
      await as(BEN)
    )
      .delete(`/v1/push-subscriptions/${installation}`)
      .expect(404);

    await ada.delete(`/v1/push-subscriptions/${installation}`).expect(204);
    await ada.delete(`/v1/push-subscriptions/${installation}`).expect(204);
    expect((await rows()).map((row) => row.installation_id)).toEqual([second]);
  });

  it('moves an installation to the account that signed in, and keeps one row per token', async () => {
    const installation = uuidv7();
    await (
      await as(ADA)
    )
      .put(`/v1/push-subscriptions/${installation}`)
      .send(body('fcm-phone'))
      .expect(201);
    // Ben signs in on the same phone: new to him.
    await (
      await as(BEN)
    )
      .put(`/v1/push-subscriptions/${installation}`)
      .send(body('fcm-phone'))
      .expect(201);
    expect(await rows()).toEqual([
      { user_id: BEN, installation_id: installation, token: 'fcm-phone' },
    ]);
    expect(
      (await (await as(ADA)).get('/v1/push-subscriptions').expect(200)).body
        .items,
    ).toEqual([]);

    // The app reinstalled: a new installation with the same token.
    const reinstalled = uuidv7();
    await (
      await as(BEN)
    )
      .put(`/v1/push-subscriptions/${reinstalled}`)
      .send(body('fcm-phone'))
      .expect(201);
    expect(await rows()).toEqual([
      { user_id: BEN, installation_id: reinstalled, token: 'fcm-phone' },
    ]);
  });

  it("takes only a person's own token", async () => {
    const path = `/v1/push-subscriptions/${uuidv7()}`;
    await (
      await asServiceAccount(app, organizationId)
    )
      .put(path)
      .send(body('fcm'))
      .expect(403);
    const session = await tokens.sign({
      sub: ADA,
      sub_type: 'user',
      org_id: organizationId,
      org_roles: ['owner'],
      project_roles: {},
      project_id: uuidv7(),
      session_id: uuidv7(),
      act: { sub: 'hephaestus', sub_type: 'service' },
      scope: 'api',
    });
    await request(app.getHttpServer())
      .put(path)
      .set('authorization', `Bearer ${session}`)
      .send(body('fcm'))
      .expect(403);
    await request(app.getHttpServer())
      .get('/v1/push-subscriptions')
      .expect(401);
    await (
      await as(ADA)
    )
      .put(path)
      .send({ platform: 'ios', token: 'fcm', appVersion: '1' })
      .expect(400);
    await (
      await as(ADA)
    )
      .put('/v1/push-subscriptions/not-a-uuid')
      .send(body('fcm'))
      .expect(400);
  });

  it('limits writes to 30 an hour per caller', async () => {
    const ada = await as(ADA);
    const installation = uuidv7();
    for (let i = 0; i < 30; i++) {
      await ada
        .put(`/v1/push-subscriptions/${installation}`)
        .send(body('fcm'))
        .expect(i === 0 ? 201 : 200);
    }
    const refused = await ada
      .delete(`/v1/push-subscriptions/${installation}`)
      .expect(429);
    expect(refused.headers['retry-after']).toBeDefined();
    // Reading isn't counted, and Ben has his own.
    await ada.get('/v1/push-subscriptions').expect(200);
    await (
      await as(BEN)
    )
      .put(`/v1/push-subscriptions/${uuidv7()}`)
      .send(body('fcm-ben'))
      .expect(201);
  });

  it('sweeps those not seen for 90 days', async () => {
    const stale = uuidv7();
    const fresh = uuidv7();
    for (const installation of [stale, fresh]) {
      await (
        await as(ADA)
      )
        .put(`/v1/push-subscriptions/${installation}`)
        .send(body(`fcm-${installation}`))
        .expect(201);
    }
    await app
      .get(DataSource)
      .query(
        `UPDATE push_subscriptions SET last_seen_at = now() - interval '91 days' WHERE installation_id = $1`,
        [stale],
      );
    expect(await app.get(PushSubscriptionSweep).tick()).toBe(1);
    expect((await rows()).map((row) => row.installation_id)).toEqual([fresh]);
    expect(await app.get(PushSubscriptionSweep).tick()).toBe(0);
  });

  it("forgets an erased account's subscriptions", async () => {
    await (
      await as(ADA)
    )
      .put(`/v1/push-subscriptions/${uuidv7()}`)
      .send(body('fcm-ada'))
      .expect(201);
    await (
      await as(BEN)
    )
      .put(`/v1/push-subscriptions/${uuidv7()}`)
      .send(body('fcm-ben'))
      .expect(201);
    await app.get(EventInbox).receive('pistis', {
      eventId: uuidv7(),
      eventType: 'user.deleted',
      schemaVersion: 1,
      aggregateId: ADA,
      aggregateVersion: 4,
      occurredAt: new Date(),
      organizationId: null,
      projectId: null,
      actor: null,
      payload: { userId: ADA },
    } as DomainEvent);
    expect((await rows()).map((row) => row.user_id)).toEqual([BEN]);
  });
});
