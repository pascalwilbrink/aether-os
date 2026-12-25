import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@episteme/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const OLGA = { person: uuidv7(), user: uuidv7() };
const ADA = { person: uuidv7(), user: uuidv7() };

interface Created {
  id: string;
  version: number;
  categoryId: string | null;
  metadata: Record<string, unknown>;
  openVersion: { id: string; revision: number };
}

describe('Taxonomy and indexing (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let olga: Client; // member, owner of what she writes
  let ada: Client; // member, approver
  let admin: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    olga = await asMember(app, orgId, ['member'], { sub: OLGA.user });
    ada = await asMember(app, orgId, ['member'], { sub: ADA.user });
    admin = await asMember(app, orgId, ['admin'], { sub: uuidv7() });
    for (const { person, user } of [OLGA, ADA]) {
      await app.get(EventInbox).receive('polis', {
        eventId: uuidv7(),
        eventType: 'person.created',
        schemaVersion: 1,
        aggregateId: person,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId: null,
        actor: null,
        payload: { personId: person, userId: user, departmentIds: [] },
      } as DomainEvent);
    }
  });

  afterEach(async () => {
    await app.close();
  });

  const knowledge = () => `/v1/organizations/${orgId}/knowledge`;
  const resources = () => `${knowledge()}/resources`;
  const resource = (id: string) => `${resources()}/${id}`;
  const versions = (id: string) => `${resource(id)}/versions`;
  const categories = () => `${knowledge()}/categories`;
  const schemas = () => `${knowledge()}/type-schemas`;

  const create = (body: Record<string, unknown> = {}) =>
    olga.post(resources()).send({
      knowledgeType: 'policy',
      title: 'Travel policy',
      stewards: [
        { role: 'owner', personId: OLGA.person },
        { role: 'approver', personId: ADA.person },
      ],
      content: '# Travel\n',
      ...body,
    });

  const publish = async (id: string, versionId: string) => {
    await olga
      .post(`${versions(id)}/${versionId}/submit`)
      .send({})
      .expect(200);
    await ada
      .post(`${versions(id)}/${versionId}/decisions`)
      .send({ decision: 'approve' })
      .expect(200);
    await admin
      .post(`${versions(id)}/${versionId}/publish`)
      .send({})
      .expect(200);
  };

  const eventsOf = async (type: string) =>
    (await outboxEvents(app)).filter((event) => event.eventType === type);

  it('keeps a two-level category tree, and filters resources by it', async () => {
    // Governing it takes org:knowledge:govern.
    await olga.post(categories()).send({ name: 'People' }).expect(403);
    const people = (
      await admin
        .post(categories())
        .send({ name: '  People ', description: 'HR and the like' })
        .expect(201)
    ).body;
    expect(people).toMatchObject({
      name: 'People',
      parentId: null,
      resourceCount: 0,
      version: 1,
    });
    const hiring = (
      await admin
        .post(categories())
        .send({ name: 'Hiring', parentId: people.id })
        .expect(201)
    ).body;
    const finance = (
      await admin.post(categories()).send({ name: 'Finance' }).expect(201)
    ).body;

    // Unique among siblings, ignoring case; two levels; known parents.
    const taken = await admin
      .post(categories())
      .send({ name: 'people' })
      .expect(409);
    expect(taken.body.code).toBe('CATEGORY_EXISTS');
    await admin.post(categories()).send({ name: 'Hiring' }).expect(201); // a top-level one may share a child's name
    const deep = await admin
      .post(categories())
      .send({ name: 'Interviews', parentId: hiring.id })
      .expect(409);
    expect(deep.body.code).toBe('CATEGORY_TOO_DEEP');
    const unknown = await admin
      .post(categories())
      .send({ name: 'X', parentId: uuidv7() })
      .expect(409);
    expect(unknown.body.code).toBe('UNKNOWN_CATEGORY');
    // A category with children stays at the top.
    const moved = await admin
      .put(`${categories()}/${people.id}`)
      .send({ name: 'People', parentId: finance.id })
      .expect(409);
    expect(moved.body.code).toBe('CATEGORY_TOO_DEEP');

    // Resources in it; listing a parent includes its children's.
    const inHiring = (
      await create({ title: 'Interviewing', categoryId: hiring.id }).expect(201)
    ).body as Created;
    expect(inHiring.categoryId).toBe(hiring.id);
    const inFinance = (
      await create({ title: 'Expenses', categoryId: finance.id }).expect(201)
    ).body as Created;
    await create({ title: 'Loose' }).expect(201);
    const bad = await create({ categoryId: uuidv7() }).expect(409);
    expect(bad.body.code).toBe('UNKNOWN_CATEGORY');

    const listed = async (categoryId: string) =>
      (
        await olga.get(resources()).query({ categoryId }).expect(200)
      ).body.items.map((r: { id: string }) => r.id);
    expect(await listed(people.id)).toEqual([inHiring.id]);
    expect(await listed(finance.id)).toEqual([inFinance.id]);

    const list = (await olga.get(categories()).expect(200)).body.items as {
      id: string;
      name: string;
      resourceCount: number;
    }[];
    expect(list.map((c) => c.name)).toEqual([
      'Finance',
      'Hiring',
      'People',
      'Hiring',
    ]);
    expect(list.find((c) => c.id === hiring.id)?.resourceCount).toBe(1);

    // Moving a resource out, and renaming with If-Match.
    const updated = (
      await olga
        .put(resource(inFinance.id))
        .send({ title: 'Expenses', categoryId: null })
        .expect(200)
    ).body as Created;
    expect(updated.categoryId).toBeNull();
    const [resourceUpdated] = (
      await eventsOf('knowledge-resource.updated')
    ).slice(-1);
    expect(resourceUpdated.payload).toMatchObject({
      changedFields: ['category'],
      resource: { categoryId: null },
    });
    await admin
      .put(`${categories()}/${finance.id}`)
      .set('If-Match', '7')
      .send({ name: 'Money' })
      .expect(412);
    const renamed = (
      await admin
        .put(`${categories()}/${finance.id}`)
        .set('If-Match', '1')
        .send({ name: 'Money' })
        .expect(200)
    ).body;
    expect(renamed).toMatchObject({ name: 'Money', version: 2 });

    // Deleting: only empty ones.
    const inUse = await admin
      .delete(`${categories()}/${people.id}`)
      .expect(409);
    expect(inUse.body.code).toBe('CATEGORY_IN_USE');
    await admin.delete(`${categories()}/${hiring.id}`).expect(409);
    await admin.delete(`${categories()}/${finance.id}`).expect(204);

    expect(
      (await eventsOf('knowledge-category.created')).map((e) => e.aggregateId),
    ).toContain(people.id);
    expect(await eventsOf('knowledge-category.updated')).toHaveLength(1);
    const [deleted] = await eventsOf('knowledge-category.deleted');
    expect(deleted).toMatchObject({
      aggregateId: finance.id,
      projectId: null,
      payload: { category: { id: finance.id, parentId: null } },
    });
  });

  it("checks a resource's metadata against its type's schema", async () => {
    // Without a schema, a type carries no metadata.
    const none = await create({ metadata: { owner: 'x' } }).expect(400);
    expect(none.body.errors[0].pointer).toBe('/metadata/owner');

    await olga.put(`${schemas()}/policy`).send({ fields: [] }).expect(403);
    const invalid = await admin
      .put(`${schemas()}/policy`)
      .send({
        fields: [
          { key: 'risk', label: 'Risk', type: 'select' },
          { key: 'risk', label: 'Again', type: 'text', options: ['a'] },
        ],
      })
      .expect(400);
    expect(
      invalid.body.errors.map((e: { pointer: string }) => e.pointer),
    ).toEqual(['/fields/0/options', '/fields/1/key', '/fields/1/options']);

    const schema = (
      await admin
        .put(`${schemas()}/policy`)
        .send({
          fields: [
            {
              key: 'effectiveFrom',
              label: 'Effective from',
              type: 'date',
              required: true,
            },
            {
              key: 'risk',
              label: 'Risk',
              type: 'select',
              options: ['low', 'high'],
            },
            { key: 'source', label: 'Source', type: 'url' },
          ],
        })
        .expect(200)
    ).body;
    expect(schema).toMatchObject({ knowledgeType: 'policy', version: 1 });
    expect(schema.fields[0]).toMatchObject({
      required: true,
      options: null,
      description: null,
    });

    const missing = await create({ metadata: { risk: 'medium' } }).expect(400);
    expect(
      missing.body.errors.map((e: { pointer: string }) => e.pointer).sort(),
    ).toEqual(['/metadata/effectiveFrom', '/metadata/risk']);
    const created = (
      await create({
        metadata: { effectiveFrom: '2027-01-01', risk: 'high' },
      }).expect(201)
    ).body as Created;
    expect(created.metadata).toEqual({
      effectiveFrom: '2027-01-01',
      risk: 'high',
    });
    // Another type isn't affected.
    await create({ knowledgeType: 'runbook', metadata: {} }).expect(201);

    // Left out, it stays; given, it's checked and replaces what was there.
    const kept = (
      await olga.put(resource(created.id)).send({ title: 'Travel' }).expect(200)
    ).body as Created;
    expect(kept.metadata).toEqual(created.metadata);
    await olga
      .put(resource(created.id))
      .send({ title: 'Travel', metadata: { source: 'ftp://x' } })
      .expect(400);
    const replaced = (
      await olga
        .put(resource(created.id))
        .send({
          title: 'Travel',
          metadata: { effectiveFrom: '2027-02-01', source: 'https://x.org' },
        })
        .expect(200)
    ).body as Created;
    expect(replaced.metadata).toEqual({
      effectiveFrom: '2027-02-01',
      source: 'https://x.org',
    });

    expect(
      (await olga.get(schemas()).expect(200)).body.items.map(
        (s: { knowledgeType: string }) => s.knowledgeType,
      ),
    ).toEqual(['policy']);
    const [updated] = await eventsOf('knowledge-type-schema.updated');
    expect(updated.payload).toEqual({
      knowledgeType: 'policy',
      fieldKeys: ['effectiveFrom', 'risk', 'source'],
    });

    // Setting the same fields again changes nothing; deleting drops it.
    await admin
      .put(`${schemas()}/policy`)
      .set('If-Match', '1')
      .send({ fields: schema.fields })
      .expect(200);
    await admin.delete(`${schemas()}/policy`).expect(204);
    await admin.delete(`${schemas()}/policy`).expect(204);
    expect((await olga.get(schemas()).expect(200)).body.items).toEqual([]);
    expect(await eventsOf('knowledge-type-schema.deleted')).toHaveLength(1);
  });

  it('asks Seshat to index a resource, or the organization, again', async () => {
    const travel = (await create().expect(201)).body as Created;
    const expenses = (await create({ title: 'Expenses' }).expect(201))
      .body as Created;
    const draft = (await create({ title: 'Draft only' }).expect(201))
      .body as Created;
    await publish(travel.id, travel.openVersion.id);
    await publish(expenses.id, expenses.openVersion.id);

    const answer = (
      eventType: string,
      resourceId: string,
      versionId: string,
      payload: Record<string, unknown>,
    ) =>
      app.get(EventInbox).receive('seshat', {
        eventId: uuidv7(),
        eventType,
        schemaVersion: 1,
        aggregateId: resourceId,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId: null,
        actor: null,
        payload: { resourceId, versionId, versionNumber: 1, ...payload },
      } as DomainEvent);
    await answer(
      'knowledge-indexing.failed',
      travel.id,
      travel.openVersion.id,
      {
        error: 'Seshat could not read it',
      },
    );
    await answer(
      'knowledge-indexing.completed',
      expenses.id,
      expenses.openVersion.id,
      { itemId: uuidv7(), itemVersion: 1, chunkCount: 2 },
    );

    // What isn't searchable, for those who govern.
    await olga.get(`${knowledge()}/indexing`).expect(403);
    const failed = (await admin.get(`${knowledge()}/indexing`).expect(200))
      .body;
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]).toMatchObject({
      resource: { id: travel.id, title: 'Travel policy', status: 'active' },
      versionId: travel.openVersion.id,
      versionNumber: 1,
      indexing: { status: 'failed', error: 'Seshat could not read it' },
    });
    expect(
      (
        await admin
          .get(`${knowledge()}/indexing`)
          .query({ status: 'pending' })
          .expect(200)
      ).body.items,
    ).toEqual([]);

    // One resource: govern (or own it); only an authoritative one.
    const notPublished = await admin
      .post(`${resource(draft.id)}/reindex`)
      .expect(409);
    expect(notPublished.body.code).toBe('NOT_PUBLISHED');
    await ada.post(`${resource(travel.id)}/reindex`).expect(403);
    const again = (
      await admin.post(`${resource(travel.id)}/reindex`).expect(202)
    ).body;
    expect(again.publishedVersion.indexing).toMatchObject({
      status: 'pending',
      error: null,
    });
    const [requested] = await eventsOf('knowledge-version.reindex-requested');
    expect(requested).toMatchObject({
      aggregateId: travel.id,
      aggregateVersion: again.version,
      payload: {
        resource: { id: travel.id },
        version: { id: travel.openVersion.id, state: 'published' },
      },
    });
    const audit = (
      await admin.get(`${resource(travel.id)}/audit`).expect(200)
    ).body.items.map((e: { action: string }) => e.action);
    expect(audit).toContain('reindex_requested');

    // The organization: failed ones by default, all on request.
    await answer(
      'knowledge-indexing.failed',
      travel.id,
      travel.openVersion.id,
      {
        error: 'Still failing',
      },
    );
    await olga.post(`${knowledge()}/reindex`).send({}).expect(403);
    expect(
      (await admin.post(`${knowledge()}/reindex`).send({}).expect(202)).body,
    ).toEqual({ requested: 1, truncated: false });
    expect(
      (
        await admin
          .post(`${knowledge()}/reindex`)
          .send({ only: 'all' })
          .expect(202)
      ).body,
    ).toEqual({ requested: 2, truncated: false });
    expect(await eventsOf('knowledge-version.reindex-requested')).toHaveLength(
      4,
    );
    const pending = (
      await admin
        .get(`${knowledge()}/indexing`)
        .query({ status: 'pending' })
        .expect(200)
    ).body.items.map((e: { resource: { id: string } }) => e.resource.id);
    expect(pending.sort()).toEqual([travel.id, expenses.id].sort());
  });
});
