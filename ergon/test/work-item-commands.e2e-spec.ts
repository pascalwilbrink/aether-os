import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';

describe('The work-item.create command (e2e)', () => {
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

  it('drops a command without an organization', async () => {
    await deliver(command({}, { organizationId: null }));
    expect(await outboxEvents(app)).toHaveLength(0);
  });
});
