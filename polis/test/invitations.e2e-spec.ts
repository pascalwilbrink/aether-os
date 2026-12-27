import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent, type PistisEvents } from '@polis/core';
import { InvitationExpiry } from '@polis/persons';

import { createApp } from './app.js';
import { asMember, asOwner, type Client, foundOrganization } from './auth.js';
import { outboxEvents } from './outbox.js';

type UserSnapshot = PistisEvents.PistisEventPayloads['user.created'];

describe('Invitations (e2e)', () => {
  let app: INestApplication<App>;
  let orgId: string;
  let owner: Client;
  let base: string;

  beforeEach(async () => {
    app = await createApp();
    orgId = (await foundOrganization(app, 'acme')).id;
    owner = await asOwner(app, orgId);
    base = `/v1/organizations/${orgId}`;
  });

  afterEach(async () => {
    await app.close();
  });

  /** One of Pistis's user events, through Polis's inbox. */
  const userEvent = (
    userId: string,
    version: number,
    email: string,
    emailVerified: boolean,
  ) =>
    app.get(EventInbox).receive('pistis', {
      eventId: uuidv7(),
      eventType: version === 1 ? 'user.created' : 'user.updated',
      schemaVersion: 1,
      aggregateId: userId,
      aggregateVersion: version,
      occurredAt: new Date(),
      organizationId: null,
      projectId: null,
      actor: null,
      payload: {
        userId,
        displayName: 'Someone',
        email,
        status: 'active',
        emailVerified,
      },
    } as DomainEvent<UserSnapshot>);

  const person = async (email: string, invitation?: Record<string, unknown>) =>
    (
      await owner
        .post(`${base}/persons`)
        .send({ name: email, email, ...(invitation ? { invitation } : {}) })
        .expect(201)
    ).body as {
      id: string;
      userId: string | null;
      invitation: { status: string } | null;
    };

  const membershipOf = async (userId: string) => {
    const res = await owner
      .get(`${base}/memberships?subjectType=user&limit=100`)
      .expect(200);
    return (
      res.body.items as {
        subject: string;
        roles: string[];
        createdBy: string;
      }[]
    ).find((item) => item.subject === userId);
  };

  const events = async (prefix: string) =>
    (await outboxEvents(app)).filter((event) =>
      event.eventType.startsWith(prefix),
    );

  it('grants the invited role once the person signs up with a verified address', async () => {
    const ada = await person('ada@example.com');
    expect(ada.invitation).toBeNull();

    const invited = await owner
      .post(`${base}/persons/${ada.id}/invitation`)
      .send({ role: 'member' })
      .expect(201);
    expect(invited.body).toMatchObject({
      personId: ada.id,
      role: 'member',
      status: 'pending',
      invitedBy: 'user-1',
      membershipId: null,
      version: 1,
    });
    const days =
      (Date.parse(invited.body.expiresAt) -
        Date.parse(invited.body.createdAt)) /
      86_400_000;
    expect(days).toBe(30);

    // A sign-up with an unverified address links them, and grants nothing.
    const userId = uuidv7();
    await userEvent(userId, 1, 'ada@example.com', false);
    let read = await owner.get(`${base}/persons/${ada.id}`).expect(200);
    expect(read.body).toMatchObject({
      userId,
      invitation: { status: 'pending', role: 'member' },
    });
    expect(await membershipOf(userId)).toBeUndefined();

    // Pistis verifies the address: the invitation applies.
    await userEvent(userId, 2, 'ada@example.com', true);
    expect(await membershipOf(userId)).toMatchObject({
      roles: ['member'],
      createdBy: 'user-1',
    });
    const accepted = await owner
      .get(`${base}/persons/${ada.id}/invitation`)
      .expect(200);
    expect(accepted.body).toMatchObject({
      status: 'accepted',
      membershipId: expect.any(String),
      decidedAt: expect.any(String),
      version: 2,
    });
    read = await owner.get(`${base}/persons/${ada.id}`).expect(200);
    expect(read.body.invitation).toMatchObject({ status: 'accepted' });

    const invitationEvents = await events('person-invitation.');
    expect(invitationEvents.map((event) => event.eventType)).toEqual([
      'person-invitation.created',
      'person-invitation.accepted',
    ]);
    expect(invitationEvents[1]).toMatchObject({
      aggregateId: invited.body.id,
      aggregateVersion: 2,
      actor: null,
      payload: {
        invitationId: invited.body.id,
        personId: ada.id,
        userId,
        role: 'member',
        invitedBy: 'user-1',
        membershipId: accepted.body.membershipId,
      },
    });
    expect(JSON.stringify(invitationEvents)).not.toContain('ada@example.com');
    expect(
      (await events('membership.granted')).some(
        (event) => event.aggregateId === accepted.body.membershipId,
      ),
    ).toBe(true);
  });

  it('applies at once for a signed-up, verified user, with the person in one call', async () => {
    const userId = uuidv7();
    await userEvent(userId, 1, 'grace@example.com', true);

    const grace = await person('grace@example.com', {
      role: 'admin',
      expiresInDays: 7,
    });
    expect(grace).toMatchObject({
      userId,
      invitation: { role: 'admin', status: 'accepted' },
    });
    expect(await membershipOf(userId)).toMatchObject({ roles: ['admin'] });

    // They have access now: nothing to invite them to.
    const again = await owner
      .post(`${base}/persons/${grace.id}/invitation`)
      .send({ role: 'viewer' })
      .expect(409);
    expect(again.body.code).toBe('PERSON_HAS_ACCESS');
  });

  it('refuses a second pending invitation, owners, and invitations on PUT', async () => {
    const ada = await person('ada@example.com', { role: 'viewer' });
    expect(ada.invitation).toMatchObject({ status: 'pending' });

    const twice = await owner
      .post(`${base}/persons/${ada.id}/invitation`)
      .send({ role: 'member' })
      .expect(409);
    expect(twice.body.code).toBe('INVITATION_PENDING');
    await owner
      .post(`${base}/persons/${ada.id}/invitation`)
      .send({ role: 'owner' })
      .expect(400);
    await owner
      .post(`${base}/persons/${ada.id}/invitation`)
      .send({ role: 'member', expiresInDays: 91 })
      .expect(400);
    const put = await owner
      .put(`${base}/persons/${ada.id}`)
      .send({
        name: 'Ada',
        email: 'ada@example.com',
        invitation: { role: 'member' },
      })
      .expect(400);
    expect(put.body.errors[0].pointer).toBe('/invitation');

    // Members can't invite.
    const member = await asMember(app, orgId, ['member'], { sub: 'user-2' });
    await member
      .post(`${base}/persons/${ada.id}/invitation/revoke`)
      .expect(403);
  });

  it('revokes, idempotently, and a revoked invitation grants nothing', async () => {
    const ada = await person('ada@example.com', { role: 'member' });

    const revoked = await owner
      .post(`${base}/persons/${ada.id}/invitation/revoke`)
      .expect(200);
    expect(revoked.body).toMatchObject({
      status: 'revoked',
      revokedBy: 'user-1',
      revokeReason: 'revoked',
      version: 2,
    });
    const again = await owner
      .post(`${base}/persons/${ada.id}/invitation/revoke`)
      .expect(200);
    expect(again.body.version).toBe(2);

    const userId = uuidv7();
    await userEvent(userId, 1, 'ada@example.com', true);
    expect(await membershipOf(userId)).toBeUndefined();
    expect(
      (await events('person-invitation.')).map((event) => event.eventType),
    ).toEqual(['person-invitation.created', 'person-invitation.revoked']);

    // Invited again, it applies at once; then it can't be revoked.
    await owner
      .post(`${base}/persons/${ada.id}/invitation`)
      .send({ role: 'member' })
      .expect(201);
    const notPending = await owner
      .post(`${base}/persons/${ada.id}/invitation/revoke`)
      .expect(409);
    expect(notPending.body.code).toBe('INVITATION_NOT_PENDING');
  });

  it('revokes an invitation whose inviter lost access by the time it applies', async () => {
    await owner
      .post(`${base}/memberships`)
      .send({ subjectType: 'user', subject: 'admin-1', roles: ['admin'] })
      .expect(201);
    const admin = await asMember(app, orgId, ['admin'], { sub: 'admin-1' });
    const ada = (
      await admin
        .post(`${base}/persons`)
        .send({
          name: 'Ada',
          email: 'ada@example.com',
          invitation: { role: 'member' },
        })
        .expect(201)
    ).body as { id: string };

    const memberships = await owner
      .get(`${base}/memberships?subjectType=user`)
      .expect(200);
    const adminMembership = (
      memberships.body.items as { id: string; subject: string }[]
    ).find((item) => item.subject === 'admin-1')!;
    await owner
      .put(`${base}/memberships/${adminMembership.id}`)
      .send({ roles: ['member'] })
      .expect(200);

    const userId = uuidv7();
    await userEvent(userId, 1, 'ada@example.com', true);
    expect(await membershipOf(userId)).toBeUndefined();
    const read = await owner
      .get(`${base}/persons/${ada.id}/invitation`)
      .expect(200);
    expect(read.body).toMatchObject({
      status: 'revoked',
      revokedBy: null,
      revokeReason: 'inviter_lost_access',
    });
  });

  it('accepts without a membership when the user became a member meanwhile', async () => {
    const ada = await person('ada@example.com', { role: 'admin' });
    const userId = uuidv7();
    await owner
      .post(`${base}/memberships`)
      .send({ subjectType: 'user', subject: userId, roles: ['viewer'] })
      .expect(201);

    await userEvent(userId, 1, 'ada@example.com', true);
    expect(await membershipOf(userId)).toMatchObject({ roles: ['viewer'] });
    const read = await owner
      .get(`${base}/persons/${ada.id}/invitation`)
      .expect(200);
    expect(read.body).toMatchObject({
      status: 'accepted',
      membershipId: null,
    });
  });

  it('lets owners stop requiring verified addresses, applying what waited', async () => {
    const settings = await owner.get(`${base}/settings`).expect(200);
    expect(settings.body).toEqual({
      organizationId: orgId,
      invitations: { requireVerifiedEmail: true },
      security: { requireMfa: 'none' },
      version: 1,
    });
    expect(settings.headers.etag).toBe('"1"');

    const ada = await person('ada@example.com', { role: 'member' });
    const userId = uuidv7();
    await userEvent(userId, 1, 'ada@example.com', false);
    expect(await membershipOf(userId)).toBeUndefined();

    // Admins can't change it.
    const admin = await asMember(app, orgId, ['admin'], { sub: 'admin-1' });
    await admin
      .put(`${base}/settings/invitations`)
      .send({ requireVerifiedEmail: false })
      .expect(403);
    await owner
      .put(`${base}/settings/invitations`)
      .set('if-match', '"7"')
      .send({ requireVerifiedEmail: false })
      .expect(412);

    const changed = await owner
      .put(`${base}/settings/invitations`)
      .set('if-match', '"1"')
      .send({ requireVerifiedEmail: false })
      .expect(200);
    expect(changed.body).toEqual({
      organizationId: orgId,
      invitations: { requireVerifiedEmail: false },
      security: { requireMfa: 'none' },
      version: 2,
    });
    expect(await membershipOf(userId)).toMatchObject({ roles: ['member'] });
    const read = await owner
      .get(`${base}/persons/${ada.id}/invitation`)
      .expect(200);
    expect(read.body.status).toBe('accepted');
    expect(await events('organization-settings.updated')).toEqual([
      expect.objectContaining({
        aggregateId: orgId,
        aggregateVersion: 2,
        payload: {
          organizationId: orgId,
          changed: ['invitations.requireVerifiedEmail'],
          invitations: { requireVerifiedEmail: false },
          security: { requireMfa: 'none' },
        },
      }),
    ]);

    // The same again: no new version, no event.
    const same = await owner
      .put(`${base}/settings/invitations`)
      .send({ requireVerifiedEmail: false })
      .expect(200);
    expect(same.body.version).toBe(2);
    expect(await events('organization-settings.updated')).toHaveLength(1);
  });

  it('lets owners require a second factor', async () => {
    const admin = await asMember(app, orgId, ['admin'], { sub: 'admin-1' });
    await admin
      .put(`${base}/settings/security`)
      .send({ requireMfa: 'everyone' })
      .expect(403);
    await owner
      .put(`${base}/settings/security`)
      .send({ requireMfa: 'sometimes' })
      .expect(400);
    await owner
      .put(`${base}/settings/security`)
      .set('if-match', '"7"')
      .send({ requireMfa: 'admins' })
      .expect(412);

    const changed = await owner
      .put(`${base}/settings/security`)
      .set('if-match', '"1"')
      .send({ requireMfa: 'admins' })
      .expect(200);
    expect(changed.body).toEqual({
      organizationId: orgId,
      invitations: { requireVerifiedEmail: true },
      security: { requireMfa: 'admins' },
      version: 2,
    });
    expect(changed.headers.etag).toBe('"2"');
    expect(await events('organization-settings.updated')).toEqual([
      expect.objectContaining({
        aggregateId: orgId,
        aggregateVersion: 2,
        payload: {
          organizationId: orgId,
          changed: ['security.requireMfa'],
          invitations: { requireVerifiedEmail: true },
          security: { requireMfa: 'admins' },
        },
      }),
    ]);

    const same = await owner
      .put(`${base}/settings/security`)
      .send({ requireMfa: 'admins' })
      .expect(200);
    expect(same.body.version).toBe(2);
    expect(await events('organization-settings.updated')).toHaveLength(1);
    const read = await admin.get(`${base}/settings`).expect(200);
    expect(read.body.security).toEqual({ requireMfa: 'admins' });
  });

  it('expires invitations past their time', async () => {
    const ada = await person('ada@example.com', {
      role: 'member',
      expiresInDays: 1,
    });

    expect(await app.get(InvitationExpiry).tick(new Date())).toBe(0);
    expect(
      await app
        .get(InvitationExpiry)
        .tick(new Date(Date.now() + 2 * 86_400_000)),
    ).toBe(1);
    const read = await owner
      .get(`${base}/persons/${ada.id}/invitation`)
      .expect(200);
    expect(read.body).toMatchObject({ status: 'expired', version: 2 });
    expect(await events('person-invitation.expired')).toHaveLength(1);

    const userId = uuidv7();
    await userEvent(userId, 1, 'ada@example.com', true);
    expect(await membershipOf(userId)).toBeUndefined();
  });

  it("revokes a deleted person's invitation and lists invitations by status", async () => {
    const ada = await person('ada@example.com', { role: 'member' });
    const grace = await person('grace@example.com', { role: 'viewer' });

    await owner.delete(`${base}/persons/${ada.id}`).expect(204);
    const revoked = (await events('person-invitation.revoked'))[0];
    expect(revoked.payload).toMatchObject({
      personId: ada.id,
      reason: 'person_deleted',
    });

    const pending = await owner
      .get(`${base}/invitations?status=pending`)
      .expect(200);
    expect(
      (pending.body.items as { personId: string }[]).map((i) => i.personId),
    ).toEqual([grace.id]);
    const all = await owner.get(`${base}/invitations`).expect(200);
    expect(all.body.items).toHaveLength(2);
    await owner.get(`${base}/persons/${ada.id}/invitation`).expect(404);
  });
});
