import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

describe('Work handoffs (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  const OWNER_SUB = uuidv7();
  const PERSON = uuidv7(); // the owner's own person
  const REVIEWER = uuidv7();
  const AGENT = uuidv7();

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner'], { sub: OWNER_SUB });
    await deliver('polis', 'person.created', PERSON, {
      personId: PERSON,
      userId: OWNER_SUB,
      departmentIds: [],
    });
    await deliver('polis', 'person.created', REVIEWER, {
      personId: REVIEWER,
      userId: null,
      departmentIds: [],
    });
    await deliver('agora', 'agent.created', AGENT, {
      agentId: AGENT,
      name: 'Coder',
      description: '',
      createdBy: 'owner-1',
      createdAt: new Date().toISOString(),
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const deliver = (
    source: string,
    eventType: string,
    aggregateId: string,
    payload: unknown,
  ) =>
    app.get(EventInbox).receive(source, {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload,
    } as DomainEvent);

  const items = () => `/v1/organizations/${orgId}/work-items`;
  const handoffs = (id: string) => `${items()}/${id}/handoffs`;

  const createItem = async () =>
    (
      await owner
        .post(items())
        .send({ type: 'task', title: 'Fix the build', projectId })
        .expect(201)
    ).body as { id: string };

  const activeAssignments = async (id: string) =>
    (
      (
        await owner
          .get(`${items()}/${id}/assignments?status=active`)
          .expect(200)
      ).body.items as { role: string; assignee: { kind: string; id: string } }[]
    ).map((a) => `${a.role}:${a.assignee.kind}`);

  it('asks for a review, and accepting it makes a reviewer', async () => {
    const item = await createItem();
    await owner
      .post(`${items()}/${item.id}/assignments`)
      .send({ assignee: { kind: 'agent', id: AGENT }, role: 'responsible' })
      .expect(201);

    const requested = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'review',
        to: { kind: 'person', id: REVIEWER },
        reason: 'Please check the fix',
      })
      .expect(201);
    expect(requested.body).toMatchObject({
      kind: 'review',
      status: 'requested',
      from: { kind: 'agent', id: AGENT, versionId: null },
      to: { kind: 'person', id: REVIEWER, versionId: null },
      requestedBy: { sub: OWNER_SUB },
      resolvedBy: null,
      assignmentId: null,
      version: 1,
    });

    // One waits at a time.
    const second = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'assistance',
        to: { kind: 'agent', id: AGENT },
        reason: 'Help',
      })
      .expect(409);
    expect(second.body.code).toBe('HANDOFF_PENDING');

    const accepted = await owner
      .post(`${handoffs(item.id)}/${requested.body.id}/accept`)
      .send({ comment: 'On it' })
      .expect(200);
    expect(accepted.body).toMatchObject({
      status: 'accepted',
      comment: 'On it',
      resolvedBy: { sub: OWNER_SUB },
      version: 2,
    });
    expect(accepted.body.assignmentId).toEqual(expect.any(String));
    expect((await activeAssignments(item.id)).sort()).toEqual([
      'responsible:agent',
      'reviewer:person',
    ]);

    const again = await owner
      .post(`${handoffs(item.id)}/${requested.body.id}/decline`)
      .send({})
      .expect(409);
    expect(again.body.code).toBe('HANDOFF_RESOLVED');

    // The work's status didn't move.
    expect(
      (await owner.get(`${items()}/${item.id}`).expect(200)).body.status,
    ).toBe('backlog');

    const activity = (
      await owner.get(`${items()}/${item.id}/activity`).expect(200)
    ).body.items.map((a: { kind: string }) => a.kind);
    expect(activity).toEqual([
      'created',
      'assignment_started',
      'handoff_requested',
      'assignment_started',
      'handoff_resolved',
    ]);
    const events = (await outboxEvents(app)).filter((e) =>
      e.eventType.startsWith('work-handoff.'),
    );
    expect(
      events.map((e) => [
        e.eventType,
        e.aggregateVersion,
        (e.payload as { status: string }).status,
      ]),
    ).toEqual([
      ['work-handoff.requested', 1, 'requested'],
      ['work-handoff.resolved', 2, 'accepted'],
    ]);
  });

  it('delegates responsibility, declines and cancels', async () => {
    const item = await createItem();
    const delegation = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'delegation',
        to: { kind: 'agent', id: AGENT },
        reason: 'Yours',
      })
      .expect(201);
    expect(delegation.body.from).toBeNull();
    await owner
      .post(`${handoffs(item.id)}/${delegation.body.id}/decline`)
      .send({ comment: 'Not now' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('declined'));
    expect(await activeAssignments(item.id)).toEqual([]);

    const again = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'delegation',
        to: { kind: 'agent', id: AGENT },
        reason: 'Yours after all',
      })
      .expect(201);
    await owner
      .post(`${handoffs(item.id)}/${again.body.id}/cancel`)
      .send({})
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('cancelled'));

    const third = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'delegation',
        to: { kind: 'agent', id: AGENT },
        reason: 'Really',
      })
      .expect(201);
    await owner
      .post(`${handoffs(item.id)}/${third.body.id}/accept`)
      .send({})
      .expect(200);
    expect(await activeAssignments(item.id)).toEqual(['responsible:agent']);

    const list = await owner.get(handoffs(item.id)).expect(200);
    expect(list.body.items.map((h: { status: string }) => h.status)).toEqual([
      'accepted',
      'cancelled',
      'declined',
    ]);
    await owner
      .get(`${handoffs(item.id)}?status=declined`)
      .expect(200)
      .expect(({ body }) => expect(body.items).toHaveLength(1));
  });

  it('assigns a person taking over work themselves at once', async () => {
    const item = await createItem();
    await owner
      .post(`${items()}/${item.id}/assignments`)
      .send({ assignee: { kind: 'agent', id: AGENT }, role: 'responsible' })
      .expect(201);
    const takeover = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'takeover',
        to: { kind: 'person', id: PERSON },
        reason: 'The agent is stuck',
      })
      .expect(201);
    expect(takeover.body).toMatchObject({
      status: 'accepted',
      from: { kind: 'agent', id: AGENT },
      resolvedBy: { sub: OWNER_SUB },
    });
    expect(await activeAssignments(item.id)).toEqual(['responsible:person']);

    // Someone else's takeover waits for a decision.
    const other = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'takeover',
        to: { kind: 'person', id: REVIEWER },
        reason: 'Over to you',
      })
      .expect(201);
    expect(other.body.status).toBe('requested');
  });

  it('refuses unknown addressees, closed work and viewers', async () => {
    const item = await createItem();
    const unknown = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'review',
        to: { kind: 'person', id: uuidv7() },
        reason: 'x',
      })
      .expect(409);
    expect(unknown.body.code).toBe('UNKNOWN_ASSIGNEE');
    await owner
      .post(handoffs(item.id))
      .send({
        kind: 'review',
        to: { kind: 'person', id: REVIEWER, versionId: uuidv7() },
        reason: 'x',
      })
      .expect(400);

    const viewer = await asMember(app, orgId, ['member'], {
      sub: 'viewer',
      projectRoles: { [projectId]: 'viewer' },
    });
    await viewer.get(handoffs(item.id)).expect(200);
    await viewer
      .post(handoffs(item.id))
      .send({
        kind: 'review',
        to: { kind: 'person', id: REVIEWER },
        reason: 'x',
      })
      .expect(403);

    const pending = await owner
      .post(handoffs(item.id))
      .send({
        kind: 'review',
        to: { kind: 'person', id: REVIEWER },
        reason: 'x',
      })
      .expect(201);
    await owner
      .post(`${items()}/${item.id}/transitions`)
      .send({ action: 'cancel' })
      .expect(200);
    const closed = await owner
      .post(`${handoffs(item.id)}/${pending.body.id}/accept`)
      .send({})
      .expect(409);
    expect(closed.body.code).toBe('WORK_ITEM_CLOSED');
    // It can still be cancelled.
    await owner
      .post(`${handoffs(item.id)}/${pending.body.id}/cancel`)
      .send({})
      .expect(200);
    await owner.get(`${handoffs(item.id)}/${uuidv7()}`).expect(404);
  });
});
