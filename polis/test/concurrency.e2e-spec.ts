import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import { createApp } from './app.js';
import { asOwner, type Client, foundOrganization } from './auth.js';

/** `ETag` / `If-Match` (`../docs/api.md`, Optimistic concurrency). */
describe('Optimistic concurrency (e2e)', () => {
  let app: INestApplication<App>;
  let orgId: string;
  let owner: Client;

  beforeEach(async () => {
    app = await createApp();
    orgId = (await foundOrganization(app, 'acme')).id;
    owner = await asOwner(app, orgId);
  });

  afterEach(async () => {
    await app.close();
  });

  it('answers ETag with the version, and refuses a change made from a stale one', async () => {
    const base = `/v1/organizations/${orgId}/departments`;
    const created = await owner
      .post(base)
      .send({ name: 'Engineering', slug: 'engineering', description: '' })
      .expect(201);
    expect(created.headers.etag).toBe('"1"');
    const url = `${base}/${created.body.id}`;

    const read = await owner.get(url).expect(200);
    expect(read.headers.etag).toBe('"1"');

    const edit = (name: string) => ({ name, description: '' });
    const first = await owner
      .put(url)
      .set('If-Match', read.headers.etag)
      .send(edit('Engineering and design'))
      .expect(200);
    expect(first.headers.etag).toBe('"2"');

    // Someone else, still holding version 1.
    const stale = await owner
      .put(url)
      .set('If-Match', '"1"')
      .send(edit('Platform'))
      .expect(412);
    expect(stale.body).toMatchObject({ code: 'VERSION_MISMATCH', status: 412 });
    expect((await owner.get(url).expect(200)).body.name).toBe(
      'Engineering and design',
    );

    // Without If-Match nothing is checked.
    await owner.put(url).send(edit('Platform')).expect(200);
    await owner.post(`${url}/archive`).set('If-Match', '"2"').expect(412);
    const archived = await owner
      .post(`${url}/archive`)
      .set('If-Match', '"3"')
      .expect(200);
    expect(archived.body.status).toBe('archived');
  });

  it('checks deletes and memberships too', async () => {
    const base = `/v1/organizations/${orgId}/memberships`;
    const created = await owner
      .post(base)
      .send({ subjectType: 'user', subject: 'user-1', roles: ['member'] })
      .expect(201);
    const url = `${base}/${created.body.id}`;
    expect((await owner.get(url).expect(200)).headers.etag).toBe('"1"');

    await owner
      .put(url)
      .set('If-Match', '"1"')
      .send({ roles: ['admin'] })
      .expect(200);
    await owner.delete(url).set('If-Match', '"1"').expect(412);
    await owner.delete(url).set('If-Match', 'W/"2"').expect(204);
  });
});
