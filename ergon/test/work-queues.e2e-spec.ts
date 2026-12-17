import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

describe('Work queues (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  const PERSON = uuidv7();
  const REVIEWER = uuidv7();

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    for (const personId of [PERSON, REVIEWER]) {
      await app.get(EventInbox).receive('polis', {
        eventId: uuidv7(),
        eventType: 'person.created',
        schemaVersion: 1,
        aggregateId: personId,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId: null,
        actor: null,
        payload: { personId, userId: null, departmentIds: [] },
      } as DomainEvent);
    }
  });

  afterEach(async () => {
    await app.close();
  });

  const items = () => `/v1/organizations/${orgId}/work-items`;
  const queues = () => `/v1/organizations/${orgId}/work-queues`;

  const createItem = async (overrides: Record<string, unknown> = {}) =>
    (
      await owner
        .post(items())
        .send({ type: 'bug', title: 'A bug', projectId, ...overrides })
        .expect(201)
    ).body as { id: string; version: number };

  const assign = (id: string, role: string, personId: string) =>
    owner
      .post(`${items()}/${id}/assignments`)
      .send({ assignee: { kind: 'person', id: personId }, role })
      .expect(201);

  const createQueue = async (body: Record<string, unknown>) =>
    (
      await owner
        .post(queues())
        .send({ projectId, ...body })
        .expect(201)
    ).body as { id: string; version: number };

  const titlesIn = async (queueId: string, query = {}) =>
    (
      (await owner.get(`${queues()}/${queueId}/items`).query(query).expect(200))
        .body.items as { title: string }[]
    ).map((item) => item.title);

  it('lists the open work its filter picks, oldest first', async () => {
    const first = await createItem({ title: 'First', priority: 'urgent' });
    await createItem({ title: 'Second', type: 'feature' });
    const third = await createItem({ title: 'Third', priority: 'high' });
    const done = await createItem({ title: 'Done' });
    await owner
      .post(`${items()}/${done.id}/transitions`)
      .send({ action: 'cancel' })
      .expect(200);
    await createItem({ title: 'Elsewhere', projectId: polis.project(orgId) });

    const triage = await createQueue({
      name: 'Triage',
      description: 'Bugs nobody has taken',
      owner: { kind: 'person', id: PERSON },
      filter: { types: ['bug'], responsible: { kind: 'none' } },
    });
    expect(await titlesIn(triage.id)).toEqual(['First', 'Third']);
    // Paged, in the same order.
    const page = await owner
      .get(`${queues()}/${triage.id}/items`)
      .query({ limit: 1 })
      .expect(200);
    expect(page.body.items.map((i: { title: string }) => i.title)).toEqual([
      'First',
    ]);
    const next = await owner
      .get(`${queues()}/${triage.id}/items`)
      .query({ limit: 1, cursor: page.body.nextCursor })
      .expect(200);
    expect(next.body.items.map((i: { title: string }) => i.title)).toEqual([
      'Third',
    ]);

    // Taken: it leaves the queue.
    await assign(first.id, 'responsible', PERSON);
    expect(await titlesIn(triage.id)).toEqual(['Third']);

    const mine = await createQueue({
      name: 'Mine, urgent',
      filter: {
        responsible: { kind: 'person', id: PERSON },
        priorities: ['urgent', 'high'],
      },
    });
    expect(await titlesIn(mine.id)).toEqual(['First']);

    const review = await createQueue({
      name: 'Needs my review',
      filter: { reviewer: { kind: 'person', id: REVIEWER } },
    });
    await assign(third.id, 'reviewer', REVIEWER);
    expect(await titlesIn(review.id)).toEqual(['Third']);

    const list = await owner.get(queues()).query({ projectId }).expect(200);
    expect(list.body.items.map((q: { name: string }) => q.name)).toEqual([
      'Mine, urgent',
      'Needs my review',
      'Triage',
    ]);
  });

  it('changes and deletes a queue, announcing it', async () => {
    const queue = await createQueue({ name: 'Triage', filter: {} });
    await owner
      .post(queues())
      .send({ projectId, name: 'Triage', filter: {} })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('WORK_QUEUE_EXISTS'));

    await owner
      .put(`${queues()}/${queue.id}`)
      .set('if-match', '"7"')
      .send({ name: 'Bugs', filter: { types: ['bug'] } })
      .expect(412);
    const changed = await owner
      .put(`${queues()}/${queue.id}`)
      .set('if-match', '"1"')
      .send({ name: 'Bugs', filter: { types: ['bug'] } })
      .expect(200);
    expect(changed.body).toMatchObject({
      name: 'Bugs',
      version: 2,
      filter: { types: ['bug'] },
      owner: null,
    });
    expect(changed.headers.etag).toBe('"2"');

    await owner.delete(`${queues()}/${queue.id}`).expect(204);
    await owner.get(`${queues()}/${queue.id}`).expect(404);

    const events = (await outboxEvents(app)).filter((event) =>
      event.eventType.startsWith('work-queue.'),
    );
    expect(
      events.map((event) => [event.eventType, event.aggregateVersion]),
    ).toEqual([
      ['work-queue.created', 1],
      ['work-queue.updated', 2],
      ['work-queue.deleted', 3],
    ]);
    expect(events[1].payload).toEqual({
      queueId: queue.id,
      projectId,
      name: 'Bugs',
      owner: null,
    });
  });

  it('checks the owner and the filter', async () => {
    const problems = async (body: Record<string, unknown>) =>
      (
        await owner
          .post(queues())
          .send({ projectId, name: 'Q', filter: {}, ...body })
          .expect(400)
      ).body.errors.map((e: { pointer: string }) => e.pointer);

    expect(await problems({ owner: { kind: 'agent', id: uuidv7() } })).toEqual([
      '/owner/kind',
    ]);
    expect(
      await problems({ filter: { responsible: { kind: 'person' } } }),
    ).toEqual(['/filter/responsible/id']);
    await owner
      .post(queues())
      .send({
        projectId,
        name: 'Q',
        filter: {},
        owner: { kind: 'person', id: uuidv7() },
      })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('UNKNOWN_ASSIGNEE'));
  });

  it('follows the permissions of the work it shows', async () => {
    const queue = await createQueue({ name: 'Triage', filter: {} });
    await createItem({ title: 'Mine' });
    const viewer = await asMember(app, orgId, ['member'], {
      sub: 'viewer-1',
      projectRoles: { [projectId]: 'viewer' },
    });
    expect(
      (await viewer.get(`${queues()}/${queue.id}/items`).expect(200)).body
        .items,
    ).toHaveLength(1);
    await viewer
      .put(`${queues()}/${queue.id}`)
      .send({ name: 'Mine', filter: {} })
      .expect(403);
    await viewer
      .post(queues())
      .send({ projectId, name: 'Other', filter: {} })
      .expect(403);
    const outsider = await asMember(app, orgId, ['member'], {
      sub: 'outsider-1',
    });
    await outsider.get(`${queues()}/${queue.id}`).expect(404);

    // The organization's queues, for work outside any project.
    const orgQueue = (
      await owner
        .post(queues())
        .send({ name: 'Department work', filter: {} })
        .expect(201)
    ).body as { id: string; projectId: string | null };
    expect(orgQueue.projectId).toBeNull();
    await createItem({ title: 'Outside', projectId: null });
    expect(await titlesIn(orgQueue.id)).toEqual(['Outside']);
  });
});
