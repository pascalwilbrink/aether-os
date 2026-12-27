import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import amqp from 'amqplib';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { inject } from 'vitest';

import { EventInbox, type DomainEvent } from '@aether-os/krepis';
import { AuditPruner, MAX_PAYLOAD_BYTES } from '@mnemon/audit';

import { asMember, createApp } from './app.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ORG = randomUUID();
const PROJECT = randomUUID();

function event(overrides: Partial<DomainEvent> = {}): DomainEvent {
  return {
    eventId: randomUUID(),
    eventType: 'task.succeeded',
    schemaVersion: 1,
    aggregateId: randomUUID(),
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: ORG,
    projectId: PROJECT,
    actor: { sub: 'user-1', sub_type: 'user' },
    payload: { taskId: 'a' },
    ...overrides,
  };
}

describe('The audit log (e2e)', () => {
  let app: INestApplication<App>;
  let inbox: EventInbox;
  const entries = `/v1/organizations/${ORG}/audit-entries`;

  beforeEach(async () => {
    app = await createApp();
    inbox = app.get(EventInbox);
  });

  afterEach(async () => {
    await app.close();
  });

  const receive = (source: string, e: DomainEvent) => inbox.receive(source, e);
  const count = async () =>
    Number(
      (
        await app
          .get(DataSource)
          .query('SELECT count(*) AS n FROM audit_entries')
      )[0].n,
    );

  it('records an event published to a service exchange', async () => {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    try {
      const channel = await connection.createChannel();
      const e = event({ eventType: 'agent.published' });
      channel.publish(
        'agora.events',
        e.eventType,
        Buffer.from(JSON.stringify(e)),
        { messageId: e.eventId, contentType: 'application/json' },
      );
      const owner = await asMember(app, ORG, 'owner');
      const deadline = Date.now() + 10_000;
      for (;;) {
        const { body } = await owner.get(entries).expect(200);
        if (body.items.length > 0) {
          expect(body.items[0]).toMatchObject({
            id: e.eventId,
            service: 'agora',
            eventType: 'agent.published',
            projectId: PROJECT,
            actor: { sub: 'user-1', type: 'user', actedFor: null },
            payload: { taskId: 'a' },
            payloadTruncated: false,
          });
          break;
        }
        if (Date.now() > deadline) {
          throw new Error('The event was never recorded');
        }
        await pause(50);
      }
    } finally {
      await connection.close();
    }
  });

  it("records Pistis's organization events, never its user events", async () => {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    try {
      const channel = await connection.createChannel();
      const publish = (e: DomainEvent) =>
        channel.publish(
          'pistis.events',
          e.eventType,
          Buffer.from(JSON.stringify(e)),
          { messageId: e.eventId, contentType: 'application/json' },
        );
      // A user event is never bound, even one that named an organization.
      publish(
        event({
          eventType: 'user.updated',
          payload: { userId: 'user-1', email: 'ada@example.com' },
        }),
      );
      const signIn = event({
        eventType: 'sign-in.succeeded',
        projectId: null,
        payload: { userId: 'user-1', clientId: 'iris', method: 'password' },
      });
      publish(signIn);
      const owner = await asMember(app, ORG, 'owner');
      const deadline = Date.now() + 10_000;
      for (;;) {
        const { body } = await owner.get(entries).expect(200);
        if (body.items.length > 0) {
          expect(body.items).toEqual([
            expect.objectContaining({
              id: signIn.eventId,
              service: 'pistis',
              eventType: 'sign-in.succeeded',
            }),
          ]);
          break;
        }
        if (Date.now() > deadline) {
          throw new Error('The sign-in was never recorded');
        }
        await pause(50);
      }
    } finally {
      await connection.close();
    }
  });

  it('records an event once, and none without an organization', async () => {
    const e = event();
    await receive('hephaestus', e);
    await receive('hephaestus', e);
    await receive('polis', event({ organizationId: null }));
    expect(await count()).toBe(1);
  });

  it('purges a deleted organization, and records nothing after', async () => {
    await receive('hephaestus', event());
    await receive('hephaestus', event({ organizationId: randomUUID() }));
    await receive(
      'polis',
      event({
        eventType: 'organization.deleted',
        aggregateId: ORG,
        projectId: null,
        payload: { organizationId: ORG },
      }),
    );
    // Others' purges reported after it start no log again.
    await receive(
      'agora',
      event({
        eventType: 'tenant-purge.completed',
        projectId: null,
        payload: { organizationId: ORG, projectId: null, service: 'agora' },
      }),
    );
    expect(await count()).toBe(1);
    const [reported] = await app
      .get(DataSource)
      .query(
        `SELECT message FROM outbox WHERE routing_key = 'tenant-purge.completed'`,
      );
    expect(reported.message.payload).toMatchObject({
      organizationId: ORG,
      service: 'mnemon',
      deletedRows: 1,
    });
  });

  it('keeps only the short fields of a large payload', async () => {
    const e = event({
      eventType: 'skill-version.published',
      payload: { skillId: 's', files: ['x'.repeat(MAX_PAYLOAD_BYTES)] },
    });
    await receive('agora', e);
    const owner = await asMember(app, ORG, 'owner');
    const { body } = await owner.get(`${entries}/${e.eventId}`).expect(200);
    expect(body).toMatchObject({
      payload: { skillId: 's' },
      payloadTruncated: true,
    });
  });

  it('lists newest first, filtered and a page at a time', async () => {
    const base = Date.now() - 60_000;
    const at = (seconds: number) => new Date(base + seconds * 1000);
    await receive(
      'hephaestus',
      event({ eventType: 'task.created', occurredAt: at(1) }),
    );
    await receive(
      'hephaestus',
      event({ eventType: 'task.succeeded', occurredAt: at(2) }),
    );
    await receive(
      'kairos',
      event({
        eventType: 'automation.created',
        projectId: null,
        occurredAt: at(3),
        actor: {
          sub: 'account-1',
          sub_type: 'service_account',
          act: { sub: 'kairos' },
        },
      }),
    );
    await receive(
      'agora',
      event({ organizationId: randomUUID(), occurredAt: at(4) }),
    );
    const admin = await asMember(app, ORG, 'admin');

    const all = await admin.get(entries).expect(200);
    expect(
      all.body.items.map((i: { eventType: string }) => i.eventType),
    ).toEqual(['automation.created', 'task.succeeded', 'task.created']);

    const tasks = await admin
      .get(entries)
      .query({ eventType: 'task.' })
      .expect(200);
    expect(tasks.body.items).toHaveLength(2);
    const exact = await admin
      .get(entries)
      .query({ eventType: 'task.created' })
      .expect(200);
    expect(exact.body.items).toHaveLength(1);
    const kairos = await admin
      .get(entries)
      .query({ service: 'kairos' })
      .expect(200);
    expect(kairos.body.items).toHaveLength(1);
    const actedFor = await admin
      .get(entries)
      .query({ actor: 'kairos' })
      .expect(200);
    expect(actedFor.body.items[0].actor).toEqual({
      sub: 'account-1',
      type: 'service_account',
      actedFor: 'kairos',
    });
    const project = await admin
      .get(entries)
      .query({ projectId: PROJECT })
      .expect(200);
    expect(project.body.items).toHaveLength(2);
    const window = await admin
      .get(entries)
      .query({ from: at(2).toISOString(), to: at(3).toISOString() })
      .expect(200);
    expect(
      window.body.items.map((i: { eventType: string }) => i.eventType),
    ).toEqual(['task.succeeded']);

    const first = await admin.get(entries).query({ limit: 2 }).expect(200);
    expect(first.body.items).toHaveLength(2);
    const second = await admin
      .get(entries)
      .query({ limit: 2, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body).toMatchObject({ nextCursor: null });
    expect(
      second.body.items.map((i: { eventType: string }) => i.eventType),
    ).toEqual(['task.created']);
    // A cursor belongs to its filters.
    await admin
      .get(entries)
      .query({ limit: 2, cursor: first.body.nextCursor, service: 'kairos' })
      .expect(400);
  });

  it('is only for owners and admins of the organization', async () => {
    const e = event();
    await receive('hephaestus', e);
    await (await asMember(app, ORG, 'member')).get(entries).expect(403);
    await (await asMember(app, ORG, 'viewer')).get(entries).expect(403);
    const other = randomUUID();
    await (
      await asMember(app, other, 'owner')
    )
      .get(`/v1/organizations/${ORG}/audit-entries`)
      .expect(404);
    // Another organization's entry is not found in one's own.
    await (
      await asMember(app, other, 'owner')
    )
      .get(`/v1/organizations/${other}/audit-entries/${e.eventId}`)
      .expect(404);
  });

  it('deletes entries past their retention', async () => {
    const old = event({ occurredAt: new Date(Date.now() - 401 * 86_400_000) });
    await receive('hephaestus', old);
    await receive('hephaestus', event());
    expect(await app.get(AuditPruner).prune()).toBe(1);
    expect(await count()).toBe(1);
  });
});
