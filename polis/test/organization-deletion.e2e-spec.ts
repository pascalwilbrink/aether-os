import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import { createApp } from './app.js';
import { tokens } from './tokens.js';
import {
  asMember,
  asOperator,
  asOwner,
  client,
  foundOrganization,
} from './auth.js';

// Deleting an organization over HTTP (docs/deletion.md): owners only, people
// only, the slug typed again, a grace period to cancel in.
describe('Organization deletion (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('asks for it, refuses writes meanwhile, and cancels', async () => {
    const org = await foundOrganization(app, 'acme');
    const owner = await asOwner(app, org.id);

    await owner
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme2' })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('CONFIRMATION_MISMATCH'));

    const deleting = await owner
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(200);
    expect(deleting.body).toMatchObject({
      status: 'deleting',
      deleteAfter: expect.any(String),
    });
    expect(
      new Date(deleting.body.deleteAfter).getTime() - Date.now(),
    ).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);

    await owner
      .post(`/v1/organizations/${org.id}/departments`)
      .send({ name: 'Engineering', slug: 'engineering', description: 'x' })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('ORGANIZATION_SUSPENDED'));

    const deletion = await owner
      .get(`/v1/organizations/${org.id}/deletion`)
      .expect(200);
    expect(deletion.body).toMatchObject({
      organizationId: org.id,
      status: 'deleting',
      requestedBy: 'user-1',
      deletedAt: null,
      purgedAt: null,
    });

    await owner
      .post(`/v1/organizations/${org.id}/cancel-deletion`)
      .expect(200)
      .expect((res) =>
        expect(res.body).toMatchObject({ status: 'active', deleteAfter: null }),
      );
  });

  it('is for owners, and for people only', async () => {
    const org = await foundOrganization(app, 'acme');
    const admin = await asMember(app, org.id, ['admin'], { sub: 'user-2' });
    await admin
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(403);
    const robot = await asMember(app, org.id, ['owner'], {
      sub: 'robot',
      subType: 'service_account',
    });
    await robot
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(403);
    // An owner who signed in six minutes ago confirms it's them first
    // (docs/mfa.md, Fresh sign-in).
    const stale = client(
      app,
      await tokens.user({
        sub: 'user-1',
        organizationId: org.id,
        roles: ['owner'],
        authTime: Math.floor(Date.now() / 1000) - 360,
      }),
    );
    const res = await stale
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(401);
    expect(res.body).toMatchObject({
      code: 'REAUTHENTICATION_REQUIRED',
      maxAge: 300,
    });
    const operator = await asOperator(app);
    await operator
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(403);
  });
});
