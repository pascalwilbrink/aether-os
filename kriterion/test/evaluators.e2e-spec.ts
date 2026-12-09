import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, asPlatform, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const version = (rubric = 'Score how well the root cause is explained.') => ({
  rubric,
  model: { provider: 'anthropic', model: 'claude-test' },
});

describe('Evaluators (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  const organizationId = uuidv7();
  const base = `/v1/organizations/${organizationId}/evaluators`;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  async function evaluator(): Promise<string> {
    const admin = await asMember(app, organizationId, ['admin']);
    const created = await admin
      .post(base)
      .send({ name: 'Root cause' })
      .expect(201);
    return created.body.id as string;
  }

  it('creates, lists, reads, changes and archives evaluators', async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const created = await admin
      .post(base)
      .send({ name: 'Root cause', description: 'Bug fixes' })
      .expect(201)
      .expect('location', new RegExp(`${base}/[0-9a-f-]{36}$`));
    expect(created.body).toMatchObject({
      organizationId,
      name: 'Root cause',
      description: 'Bug fixes',
      status: 'active',
      publishedVersionId: null,
      createdBy: 'user-1',
    });
    const id = created.body.id as string;

    const member = await asMember(app, organizationId, ['viewer']);
    const list = await member.get(base).expect(200);
    expect(list.body).toMatchObject({ items: [{ id }], nextCursor: null });
    const read = await member.get(`${base}/${id}`).expect(200);
    expect(read.headers.etag).toBe('"1"');

    const changed = await admin
      .put(`${base}/${id}`)
      .set('If-Match', read.headers.etag)
      .send({ name: 'Root causes', description: '' })
      .expect(200);
    expect(changed.headers.etag).toBe('"2"');
    // A change from an older read is refused.
    const stale = await admin
      .post(`${base}/${id}/archive`)
      .set('If-Match', read.headers.etag)
      .expect(412);
    expect(stale.body.code).toBe('VERSION_MISMATCH');
    const archived = await admin
      .post(`${base}/${id}/archive`)
      .set('If-Match', changed.headers.etag)
      .expect(200);
    expect(archived.body.status).toBe('archived');
    await admin.post(`${base}/${id}/archive`).expect(200);
    const refused = await admin
      .post(`${base}/${id}/versions`)
      .send(version())
      .expect(409);
    expect(refused.body.code).toBe('EVALUATOR_ARCHIVED');

    expect((await outboxEvents(app)).map((event) => event.eventType)).toEqual([
      'evaluator.created',
      'evaluator.updated',
      'evaluator.archived',
    ]);
  });

  it('needs org:evaluator:write to change them', async () => {
    const member = await asMember(app, organizationId, ['member']);
    await member.post(base).send({ name: 'Mine' }).expect(403);
    const id = await evaluator();
    await member.post(`${base}/${id}/versions`).send(version()).expect(403);
    await member.post(`${base}/${id}/archive`).expect(403);
  });

  it('is a 404 in another organization', async () => {
    const id = await evaluator();
    const other = await asMember(app, uuidv7(), ['owner']);
    await other
      .get(`/v1/organizations/${organizationId}/evaluators/${id}`)
      .expect(404);
  });

  it('refuses changes in a suspended organization', async () => {
    polis.suspended.add(organizationId);
    const admin = await asMember(app, organizationId, ['admin']);
    const refused = await admin.post(base).send({ name: 'x' }).expect(409);
    expect(refused.body.code).toBe('ORGANIZATION_SUSPENDED');
  });

  it('numbers versions, publishes one at a time and deprecates the previous one', async () => {
    const id = await evaluator();
    const admin = await asMember(app, organizationId, ['admin']);
    const first = await admin
      .post(`${base}/${id}/versions`)
      .send(version())
      .expect(201);
    expect(first.body).toMatchObject({
      version: 1,
      status: 'draft',
      passThreshold: 0.7,
      model: { provider: 'anthropic', model: 'claude-test' },
    });
    expect(first.headers.etag).toBe('"1"');
    const edited = await admin
      .put(`${base}/${id}/versions/${first.body.id}`)
      .set('If-Match', first.headers.etag)
      .send({ ...version('Better'), passThreshold: 0.9 })
      .expect(200);
    expect(edited.headers.etag).toBe('"2"');
    // Publishing what was read before the edit: refused.
    await admin
      .post(`${base}/${id}/versions/${first.body.id}/publish`)
      .set('If-Match', first.headers.etag)
      .expect(412);
    await admin
      .post(`${base}/${id}/versions/${first.body.id}/publish`)
      .set('If-Match', edited.headers.etag)
      .expect(200);
    // Published: no longer a draft.
    const notDraft = await admin
      .put(`${base}/${id}/versions/${first.body.id}`)
      .send(version())
      .expect(409);
    expect(notDraft.body.code).toBe('EVALUATOR_VERSION_NOT_DRAFT');

    const second = await admin
      .post(`${base}/${id}/versions`)
      .send(version())
      .expect(201);
    expect(second.body.version).toBe(2);
    await admin
      .post(`${base}/${id}/versions/${second.body.id}/publish`)
      .expect(200);

    const versions = await admin.get(`${base}/${id}/versions`).expect(200);
    expect(
      versions.body.items.map((v: { version: number; status: string }) => [
        v.version,
        v.status,
      ]),
    ).toEqual([
      [2, 'published'],
      [1, 'deprecated'],
    ]);
    const evaluatorNow = await admin.get(`${base}/${id}`).expect(200);
    expect(evaluatorNow.body.publishedVersionId).toBe(second.body.id);

    // A deprecated version can't be published again.
    const invalid = await admin
      .post(`${base}/${id}/versions/${first.body.id}/publish`)
      .expect(409);
    expect(invalid.body.code).toBe('EVALUATOR_VERSION_INVALID_TRANSITION');

    await admin
      .post(`${base}/${id}/versions/${second.body.id}/deprecate`)
      .expect(200);
    const after = await admin.get(`${base}/${id}`).expect(200);
    expect(after.body.publishedVersionId).toBeNull();

    const events = await outboxEvents(app);
    expect(events.map((event) => event.eventType)).toEqual([
      'evaluator.created',
      'evaluator-version.created',
      'evaluator-version.published',
      'evaluator-version.created',
      'evaluator-version.published',
      'evaluator-version.deprecated',
      'evaluator-version.deprecated',
    ]);
    // Each change bumps the evaluator's version.
    expect(events.map((event) => event.aggregateVersion)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it('lets platform services read an evaluator and its versions', async () => {
    const id = await evaluator();
    const admin = await asMember(app, organizationId, ['admin']);
    const draft = await admin
      .post(`${base}/${id}/versions`)
      .send(version())
      .expect(201);
    const hephaestus = await asPlatform(app, ['platform:read']);
    await hephaestus.get(`${base}/${id}`).expect(200);
    await hephaestus.get(`${base}/${id}/versions/${draft.body.id}`).expect(200);
    // Only reads.
    await hephaestus.get(base).expect(403);
    await hephaestus.post(base).send({ name: 'x' }).expect(403);
  });

  it('validates versions', async () => {
    const id = await evaluator();
    const admin = await asMember(app, organizationId, ['admin']);
    await admin
      .post(`${base}/${id}/versions`)
      .send({ ...version(), passThreshold: 1.5 })
      .expect(400);
    await admin
      .post(`${base}/${id}/versions`)
      .send({ rubric: 'x', model: { provider: 'Anthropic', model: 'm' } })
      .expect(400);
  });
});
