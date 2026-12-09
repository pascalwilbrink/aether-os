import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import amqp from 'amqplib';
import type { App } from 'supertest/types.js';
import { inject } from 'vitest';

import { asMember, client, createApp } from './app.js';
import { tokens } from './tokens.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Polis's access changes (e2e)", () => {
  let app: INestApplication<App>;
  let connection: amqp.ChannelModel;
  let channel: amqp.Channel;

  beforeEach(async () => {
    app = await createApp();
    connection = await amqp.connect(inject('rabbitmqUrl'));
    channel = await connection.createChannel();
    // Drop leftovers from earlier tests, so each test sees only its events.
    await channel.purgeQueue('loculus.polis-events');
  });

  afterEach(async () => {
    await connection.close();
    await app.close();
  });

  /** Publishes as Polis's outbox relay does. */
  function publishPolisEvent(
    eventType: string,
    organizationId: string,
    sub: string,
  ) {
    const event = {
      eventId: randomUUID(),
      eventType,
      schemaVersion: 1,
      aggregateId: randomUUID(),
      aggregateVersion: 2,
      occurredAt: new Date().toISOString(),
      organizationId,
      projectId: null,
      actor: null,
      payload: {
        membershipId: randomUUID(),
        principal: { sub, sub_type: 'user' },
        scope: { type: 'organization', organizationId },
      },
    };
    channel.publish(
      'polis.events',
      eventType,
      Buffer.from(JSON.stringify(event)),
      {
        messageId: event.eventId,
        type: eventType,
        contentType: 'application/json',
        persistent: true,
      },
    );
  }

  async function waitFor(check: () => Promise<boolean>) {
    const deadline = Date.now() + 10_000;
    while (!(await check())) {
      if (Date.now() > deadline) {
        throw new Error('Timed out');
      }
      await pause(50);
    }
  }

  it('refuses tokens issued before Polis revoked the membership', async () => {
    const orgId = randomUUID();
    const projectId = randomUUID();
    const files = `/v1/organizations/${orgId}/projects/${projectId}/files`;
    const before = await asMember(app, orgId, ['admin']);
    await before.get(files).expect(200);

    // Tokens carry their issue time in whole seconds: the change comes a
    // second later.
    await pause(1100);
    publishPolisEvent('membership.revoked', orgId, 'user-1');

    await waitFor(async () => (await before.get(files)).status === 403);
    const refused = await before.get(files).expect(403);
    expect(refused.body).toMatchObject({ code: 'ACCESS_CHANGED' });
    // Uploads too: nothing in the organization takes that token.
    await before
      .post(files)
      .send({
        fileName: 'a.txt',
        contentType: 'text/plain',
        sizeBytes: 1,
        sha256: 'a'.repeat(64),
      })
      .expect(403);

    // Someone else in the organization isn't affected, and a token issued
    // after the change (Pistis checks the membership again) is taken.
    const other = await asMember(app, orgId, ['admin'], undefined, 'user-2');
    await other.get(files).expect(200);
    await pause(1100);
    await (await asMember(app, orgId, ['admin'])).get(files).expect(200);
  });

  it('refuses them after a role change too, on every instance', async () => {
    const orgId = randomUUID();
    const files = `/v1/organizations/${orgId}/projects/${randomUUID()}/files`;
    const token = await tokens.user({
      sub: 'user-1',
      organizationId: orgId,
      roles: ['admin'],
    });
    await client(app, token).get(files).expect(200);

    await pause(1100);
    publishPolisEvent('membership.role-changed', orgId, 'user-1');
    await waitFor(
      async () => (await client(app, token).get(files)).status === 403,
    );

    // Another instance on the same database, which never got the event,
    // reads the change from the database when it starts.
    const second = await createApp(undefined, undefined, { keepData: true });
    try {
      const refused = await client(second, token).get(files).expect(403);
      expect(refused.body).toMatchObject({ code: 'ACCESS_CHANGED' });
    } finally {
      await second.close();
    }
  });
});
