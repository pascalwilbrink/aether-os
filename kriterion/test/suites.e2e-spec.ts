import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, createApp } from './app.js';
import { outboxEvents } from './outbox.js';
import { MODEL, publishedEvaluator, suiteCase } from './suites.js';

describe('Suites (e2e)', () => {
  let app: INestApplication<App>;
  const organizationId = uuidv7();
  const base = `/v1/organizations/${organizationId}/suites`;

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('creates suites and immutable, numbered versions', async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const created = await admin
      .post(base)
      .send({ name: 'Bug fixes', description: 'Small failures' })
      .expect(201)
      .expect('location', new RegExp(`${base}/[0-9a-f-]{36}$`));
    expect(created.body).toMatchObject({
      name: 'Bug fixes',
      status: 'active',
      latestVersion: 0,
      createdBy: 'user-1',
    });
    const suiteId = created.body.id as string;

    const first = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({ cases: [suiteCase('a')] })
      .expect(201)
      .expect('location', `${base}/${suiteId}/versions/1`);
    expect(first.body).toMatchObject({ suiteId, version: 1 });
    const read = await admin.get(`${base}/${suiteId}`).expect(200);
    expect(read.headers.etag).toBe(`"${read.body.version}"`);
    const second = await admin
      .post(`${base}/${suiteId}/versions`)
      .set('If-Match', read.headers.etag)
      .send({ cases: [suiteCase('a'), suiteCase('b')] })
      .expect(201);
    // A version made from the suite as it was before: refused.
    const stale = await admin
      .post(`${base}/${suiteId}/versions`)
      .set('If-Match', read.headers.etag)
      .send({ cases: [suiteCase('c')] })
      .expect(412);
    expect(stale.body.code).toBe('VERSION_MISMATCH');
    expect(second.body.version).toBe(2);

    const viewer = await asMember(app, organizationId, ['viewer']);
    expect(
      (await viewer.get(`${base}/${suiteId}`).expect(200)).body,
    ).toMatchObject({ latestVersion: 2 });
    const versions = await viewer
      .get(`${base}/${suiteId}/versions`)
      .expect(200);
    expect(
      versions.body.items.map((v: { version: number }) => v.version),
    ).toEqual([2, 1]);
    const one = await viewer.get(`${base}/${suiteId}/versions/1`).expect(200);
    expect(one.body.cases).toHaveLength(1);
    await viewer.get(`${base}/${suiteId}/versions/3`).expect(404);
    await viewer.post(base).send({ name: 'Mine' }).expect(403);

    await admin
      .put(`${base}/${suiteId}`)
      .send({ name: 'Bugs', description: '' })
      .expect(200);
    await admin.post(`${base}/${suiteId}/archive`).expect(200);
    const refused = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({ cases: [suiteCase('a')] })
      .expect(409);
    expect(refused.body.code).toBe('SUITE_ARCHIVED');

    expect((await outboxEvents(app)).map((event) => event.eventType)).toEqual([
      'suite.created',
      'suite-version.created',
      'suite-version.created',
      'suite.updated',
      'suite.archived',
    ]);
    const versionEvent = (await outboxEvents(app))[1];
    expect(versionEvent).toMatchObject({
      aggregateId: suiteId,
      aggregateVersion: 2,
      projectId: null,
      payload: { suiteId, version: 1, cases: 1 },
    });
  });

  it("pins judge checks to their evaluator's version, and refuses what can't be evaluated", async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const suiteId = (await admin.post(base).send({ name: 'Bugs' }).expect(201))
      .body.id as string;
    const { evaluatorId, versionId } = await publishedEvaluator(
      admin,
      organizationId,
    );

    const pinned = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: [
          suiteCase('a', [{ type: 'judge', evaluatorId, threshold: 0.6 }]),
        ],
      })
      .expect(201);
    expect(pinned.body.cases[0].acceptanceCriteria[0].check).toEqual({
      type: 'judge',
      evaluatorId,
      evaluatorVersionId: versionId,
      threshold: 0.6,
    });

    const draft = (
      await admin
        .post(
          `/v1/organizations/${organizationId}/evaluators/${evaluatorId}/versions`,
        )
        .send({ rubric: 'Draft', model: MODEL })
        .expect(201)
    ).body.id as string;
    const refused = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: [
          suiteCase('a', [{ type: 'manual' }]),
          suiteCase('a', [
            { type: 'judge', evaluatorId: uuidv7() },
            { type: 'judge', evaluatorId, evaluatorVersionId: draft },
          ]),
        ],
      })
      .expect(409);
    expect(refused.body.code).toBe('SUITE_VERSION_INVALID');
    expect(refused.body.detail).toContain('manual check');
    expect(refused.body.detail).toContain('Case key a is used twice.');
    expect(refused.body.detail).toContain('has no evaluator');
    expect(refused.body.detail).toContain(
      `no published or deprecated version ${draft}`,
    );
    expect(
      (await admin.get(`${base}/${suiteId}`).expect(200)).body.latestVersion,
    ).toBe(1);
  });
});
