import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@polis/core';

import { createApp } from './app.js';
import { asOwner, type Client, foundOrganization } from './auth.js';
import { outboxEvents } from './outbox.js';

// An erased account (Pistis's `user.deleted`, docs/deletion.md): Polis's
// copy becomes a tombstone, the user's memberships go, and their persons
// are unlinked and kept, with `person-account.deleted` for Kerykes.
describe('Erased accounts (e2e)', () => {
  let app: INestApplication<App>;
  let orgId: string;
  let owner: Client;
  const userId = uuidv7();

  beforeEach(async () => {
    app = await createApp();
    orgId = (await foundOrganization(app, 'acme')).id;
    owner = await asOwner(app, orgId);
  });

  afterEach(async () => {
    await app.close();
  });

  const event = <T>(
    eventType: string,
    version: number,
    payload: T,
  ): DomainEvent<T> => ({
    eventId: uuidv7(),
    eventType,
    schemaVersion: 1,
    aggregateId: userId,
    aggregateVersion: version,
    occurredAt: new Date(),
    organizationId: null,
    projectId: null,
    actor: null,
    payload,
  });
  const snapshot = {
    userId,
    displayName: 'Bob',
    email: 'bob@example.com',
    status: 'active' as const,
    emailVerified: true,
  };

  it('removes their memberships and unlinks their persons', async () => {
    const inbox = app.get(EventInbox);
    await inbox.receive('pistis', event('user.created', 1, snapshot));
    const person = (
      await owner
        .post(`/v1/organizations/${orgId}/persons`)
        .send({ name: 'Bob', email: 'bob@example.com' })
        .expect(201)
    ).body as { id: string; userId: string | null };
    expect(person.userId).toBe(userId);
    await owner
      .post(`/v1/organizations/${orgId}/memberships`)
      .send({ subjectType: 'user', subject: userId, roles: ['member'] })
      .expect(201);
    const project = (
      await owner
        .post(`/v1/organizations/${orgId}/projects`)
        .send({ name: 'App', slug: 'app', description: '' })
        .expect(201)
    ).body.id as string;
    await owner
      .post(`/v1/organizations/${orgId}/projects/${project}/memberships`)
      .send({ subjectType: 'user', subject: userId, role: 'editor' })
      .expect(201);
    const before = (await outboxEvents(app)).length;

    await inbox.receive('pistis', event('user.deleted', 2, { userId }));
    // A late, older event changes nothing.
    await inbox.receive('pistis', event('user.updated', 1, snapshot));

    const db = app.get(DataSource);
    expect(
      await db.query(
        'SELECT display_name, email, status, version FROM users WHERE id = $1',
        [userId],
      ),
    ).toEqual([
      { display_name: '', email: null, status: 'deleted', version: 2 },
    ]);
    expect(
      await db.query('SELECT id FROM memberships WHERE subject = $1', [userId]),
    ).toEqual([]);
    expect(
      await db.query('SELECT id FROM project_memberships WHERE subject = $1', [
        userId,
      ]),
    ).toEqual([]);
    const kept = await owner
      .get(`/v1/organizations/${orgId}/persons/${person.id}`)
      .expect(200);
    expect(kept.body.userId).toBeNull();

    const events = (await outboxEvents(app)).slice(before);
    expect(events.map((e) => e.eventType).sort()).toEqual([
      'membership.revoked',
      'person-account.deleted',
      'person.updated',
      'project-membership.revoked',
    ]);
    expect(
      events.find((e) => e.eventType === 'person-account.deleted'),
    ).toMatchObject({
      organizationId: orgId,
      aggregateId: person.id,
      payload: { personId: person.id, userId },
    });

    // The founder (another user) still owns the organization.
    await owner.get(`/v1/organizations/${orgId}`).expect(200);
  });
});
