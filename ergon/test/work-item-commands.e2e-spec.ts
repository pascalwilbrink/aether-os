import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';

describe('The work-item commands (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
  });

  afterEach(async () => {
    await app.close();
  });

  const items = () => `/v1/organizations/${orgId}/work-items`;

  /** A command as Kairos sends it. */
  const command = (
    workItem: Record<string, unknown>,
    overrides: Partial<DomainEvent> = {},
  ): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'work-item.create',
    schemaVersion: 1,
    aggregateId: uuidv7(),
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: { sub: 'kairos', sub_type: 'service' },
    payload: {
      automationId: AUTOMATION,
      workItem: { type: 'bug', title: 'Fix issue #12', projectId, ...workItem },
    },
    ...overrides,
  });

  /** Delivers a command as the consumer does: through the inbox. */
  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('commands', event);

  const published = async (eventType: string) =>
    (await outboxEvents(app)).filter((event) => event.eventType === eventType);

  const workItems = async () =>
    (await owner.get(items()).query({ projectId }).expect(200)).body
      .items as Record<string, unknown>[];

  it('creates a work item once per command, announcing it again when resent', async () => {
    const sent = command({ description: 'Uppercase emails cannot sign in.' });
    await deliver(sent);

    const [item] = await workItems();
    expect(item).toMatchObject({
      title: 'Fix issue #12',
      type: 'bug',
      description: 'Uppercase emails cannot sign in.',
      source: { kind: 'automation', reference: null },
      createdBy: { sub: 'kairos', subType: 'service' },
    });
    const [created] = await published('work-item.created');
    expect(created.actor).toMatchObject({ sub: 'kairos' });
    expect(created.payload).toMatchObject({
      workItem: { id: item.id },
      idempotencyKey: sent.eventId,
    });

    // Sent again (Kairos never heard back): the same work item, announced again.
    await deliver(sent);
    await deliver(command({}, { eventId: sent.eventId }));
    expect(await workItems()).toHaveLength(1);
    expect(
      (await published('work-item.created')).map(
        (event) => (event.payload as { workItem: { id: string } }).workItem.id,
      ),
    ).toEqual([item.id, item.id, item.id]);
  });

  it('creates a part of other work, in its project', async () => {
    const parent = (
      await owner
        .post(items())
        .send({ type: 'feature', title: 'Sign-in', projectId })
        .expect(201)
    ).body as { id: string };
    await deliver(command({ parentId: parent.id, projectId: undefined }));
    const children = (
      await owner
        .get(items())
        .query({ projectId, parentId: parent.id })
        .expect(200)
    ).body.items as Record<string, unknown>[];
    expect(children).toEqual([
      expect.objectContaining({ parentId: parent.id, projectId }),
    ]);
  });

  it('rejects what can never become work, without retrying', async () => {
    const archived = polis.project(orgId, 'archived');
    const sent = [
      command({ title: '' }),
      command({}, { actor: { sub: 'someone', sub_type: 'user' } }),
      command({ projectId: archived }, { projectId: archived }),
      command({ parentId: uuidv7() }),
      command({ projectId: polis.project(orgId) }),
    ];
    for (const event of sent) {
      await deliver(event);
    }

    expect(await workItems()).toHaveLength(0);
    const rejected = await published('work-item.create-rejected');
    expect(
      rejected.map((event) => ({
        key: (event.payload as { idempotencyKey: string }).idempotencyKey,
        code: (event.payload as { code: string }).code,
        automationId: (event.payload as { automationId: string }).automationId,
        aggregateId: event.aggregateId,
      })),
    ).toEqual(
      sent.map((event, i) => ({
        key: event.eventId,
        code: [
          'VALIDATION_FAILED',
          'FORBIDDEN',
          'PROJECT_ARCHIVED',
          'NOT_FOUND',
          'VALIDATION_FAILED',
        ][i],
        automationId: AUTOMATION,
        aggregateId: event.eventId,
      })),
    );
    expect(await published('work-item.created')).toHaveLength(0);
  });

  /** A transition command as Kairos sends it. */
  const transition = (
    workItemId: string,
    action: string,
    overrides: Partial<DomainEvent> = {},
  ): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'work-item.transition',
    schemaVersion: 1,
    aggregateId: workItemId,
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: { sub: 'kairos', sub_type: 'service' },
    payload: {
      automationId: AUTOMATION,
      workItemId,
      action,
      reason: 'Workflow step',
    },
    ...overrides,
  });

  const newItem = async (body: Record<string, unknown> = {}) =>
    (
      await owner
        .post(items())
        .send({ type: 'task', title: 'Write it', projectId, ...body })
        .expect(201)
    ).body as { id: string; status: string };

  it('moves work as the sending service, answering with the outcome', async () => {
    const item = await newItem({ status: 'todo' });
    const sent = transition(item.id, 'start');
    await deliver(sent);

    const read = (await owner.get(`${items()}/${item.id}`).expect(200))
      .body as Record<string, unknown>;
    expect(read.status).toBe('in_progress');
    const [changed] = await published('work-item.status-changed');
    expect(changed.actor).toMatchObject({ sub: 'kairos' });
    expect(changed.payload).toMatchObject({
      from: 'todo',
      to: 'in_progress',
      action: 'start',
      reason: 'Workflow step',
    });
    const [completed] = await published('work-item.transition-completed');
    expect(completed.aggregateId).toBe(item.id);
    expect(completed.payload).toEqual({
      idempotencyKey: sent.eventId,
      automationId: AUTOMATION,
      workItemId: item.id,
      action: 'start',
      from: 'todo',
      to: 'in_progress',
      changed: true,
    });

    // Already where the action leads: nothing changes, and it's answered.
    const again = transition(item.id, 'start');
    await deliver(again);
    expect(await published('work-item.status-changed')).toHaveLength(1);
    const answers = await published('work-item.transition-completed');
    expect(answers[1].payload).toMatchObject({
      idempotencyKey: again.eventId,
      from: 'in_progress',
      to: 'in_progress',
      changed: false,
    });
  });

  it('rejects transitions that can never happen, without retrying', async () => {
    const backlog = await newItem();
    const reviewed = await newItem({ status: 'todo', needsReview: true });
    await deliver(transition(reviewed.id, 'start'));
    const elsewhere = await newItem({ projectId: polis.project(orgId) });
    const missing = uuidv7();
    const sent = [
      transition(backlog.id, 'submit'),
      transition(reviewed.id, 'complete'),
      transition(missing, 'start'),
      transition(backlog.id, 'plan', {
        actor: { sub: 'someone', sub_type: 'user' },
      }),
      transition(backlog.id, 'fly'),
      transition(elsewhere.id, 'plan'),
    ];
    for (const event of sent) {
      await deliver(event);
    }

    const rejected = await published('work-item.transition-rejected');
    expect(
      rejected.map((event) => {
        const payload = event.payload as {
          idempotencyKey: string;
          code: string;
          workItemId: string | null;
        };
        return {
          key: payload.idempotencyKey,
          code: payload.code,
          workItemId: payload.workItemId,
          aggregateId: event.aggregateId,
        };
      }),
    ).toEqual(
      sent.map((event, i) => ({
        key: event.eventId,
        code: [
          'INVALID_TRANSITION',
          'REVIEW_REQUIRED',
          'NOT_FOUND',
          'FORBIDDEN',
          'VALIDATION_FAILED',
          'NOT_FOUND',
        ][i],
        workItemId: [
          backlog.id,
          reviewed.id,
          missing,
          backlog.id,
          backlog.id,
          elsewhere.id,
        ][i],
        aggregateId: event.eventId,
      })),
    );
    // Nothing moved: the other project's work stays in the backlog.
    const other = (await owner.get(`${items()}/${elsewhere.id}`).expect(200))
      .body as { status: string };
    expect(other.status).toBe('backlog');
    expect(
      (await published('work-item.status-changed')).map(
        (event) => (event.payload as { action: string }).action,
      ),
    ).toEqual(['start']);
  });

  describe('work-item.assign', () => {
    const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
    const OTHER = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';

    beforeEach(async () => {
      for (const [agentId, name] of [
        [AGENT, 'Coder'],
        [OTHER, 'Reviewer'],
      ]) {
        await app.get(EventInbox).receive('agora', {
          eventId: uuidv7(),
          eventType: 'agent.created',
          schemaVersion: 1,
          aggregateId: agentId,
          aggregateVersion: 1,
          occurredAt: new Date(),
          organizationId: orgId,
          projectId: null,
          actor: null,
          payload: {
            agentId,
            name,
            description: '',
            createdBy: 'owner-1',
            createdAt: new Date().toISOString(),
          },
        });
      }
    });

    const assign = (
      workItemId: string,
      assignee: Record<string, unknown>,
      role = 'responsible',
      overrides: Partial<DomainEvent> = {},
    ): DomainEvent => ({
      eventId: uuidv7(),
      eventType: 'work-item.assign',
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: { sub: 'kairos', sub_type: 'service' },
      payload: {
        automationId: AUTOMATION,
        workItemId,
        assignee,
        role,
        reason: 'Workflow step',
      },
      ...overrides,
    });

    it('assigns as the sending service, a new responsible one ending the old', async () => {
      const item = await newItem({ status: 'todo' });
      const first = assign(item.id, { kind: 'agent', id: AGENT });
      await deliver(first);

      const [started] = await published('work-assignment.changed');
      expect(started.actor).toMatchObject({ sub: 'kairos' });
      expect(started.payload).toMatchObject({
        change: 'started',
        workItemId: item.id,
        assignee: { kind: 'agent', id: AGENT, versionId: null },
        role: 'responsible',
        reason: 'Workflow step',
        commandId: first.eventId,
      });
      const [completed] = await published('work-item.assign-completed');
      const assignmentId = (started.payload as { assignmentId: string })
        .assignmentId;
      expect(completed.aggregateId).toBe(assignmentId);
      expect(completed.payload).toEqual({
        idempotencyKey: first.eventId,
        automationId: AUTOMATION,
        workItemId: item.id,
        assignmentId,
        assignee: { kind: 'agent', id: AGENT, versionId: null },
        role: 'responsible',
        changed: true,
      });

      // Already held: answered, nothing new.
      const again = assign(item.id, { kind: 'agent', id: AGENT });
      await deliver(again);
      expect(await published('work-assignment.changed')).toHaveLength(1);
      expect(
        (await published('work-item.assign-completed'))[1].payload,
      ).toMatchObject({
        idempotencyKey: again.eventId,
        assignmentId,
        changed: false,
      });

      // Another agent made responsible ends the first's assignment.
      await deliver(assign(item.id, { kind: 'agent', id: OTHER }));
      const changes = (await published('work-assignment.changed')).map(
        (event) => {
          const payload = event.payload as {
            change: string;
            assignee: { id: string };
          };
          return [payload.change, payload.assignee.id];
        },
      );
      expect(changes).toEqual([
        ['started', AGENT],
        ['ended', AGENT],
        ['started', OTHER],
      ]);
      const read = (await owner.get(`${items()}/${item.id}`).expect(200))
        .body as { responsible: { id: string } };
      expect(read.responsible).toMatchObject({ id: OTHER });
    });

    it('rejects assignments that can never happen, without retrying', async () => {
      const item = await newItem();
      const closed = await newItem({ status: 'todo' });
      await deliver(transition(closed.id, 'cancel'));
      const elsewhere = await newItem({ projectId: polis.project(orgId) });
      const missing = uuidv7();
      const sent = [
        assign(item.id, { kind: 'agent', id: uuidv7() }),
        assign(closed.id, { kind: 'agent', id: AGENT }),
        assign(missing, { kind: 'agent', id: AGENT }),
        assign(item.id, { kind: 'agent', id: AGENT }, 'responsible', {
          actor: { sub: 'someone', sub_type: 'user' },
        }),
        assign(item.id, { kind: 'robot', id: AGENT }),
        assign(item.id, { kind: 'person', id: uuidv7(), versionId: uuidv7() }),
        assign(elsewhere.id, { kind: 'agent', id: AGENT }),
      ];
      for (const event of sent) {
        await deliver(event);
      }
      const rejected = await published('work-item.assign-rejected');
      expect(
        rejected.map((event) => {
          const payload = event.payload as {
            idempotencyKey: string;
            code: string;
            workItemId: string | null;
          };
          return [payload.idempotencyKey, payload.code, payload.workItemId];
        }),
      ).toEqual(
        sent.map((event, i) => [
          event.eventId,
          [
            'UNKNOWN_ASSIGNEE',
            'WORK_ITEM_CLOSED',
            'NOT_FOUND',
            'FORBIDDEN',
            'VALIDATION_FAILED',
            'VALIDATION_FAILED',
            'NOT_FOUND',
          ][i],
          [
            item.id,
            closed.id,
            missing,
            item.id,
            item.id,
            item.id,
            elsewhere.id,
          ][i],
        ]),
      );
      expect(await published('work-assignment.changed')).toHaveLength(0);
    });
  });

  it('drops a command without an organization', async () => {
    await deliver(command({}, { organizationId: null }));
    expect(await outboxEvents(app)).toHaveLength(0);
  });
});
