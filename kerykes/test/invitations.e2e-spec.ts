import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@kerykes/core';
import { EmailDispatcher } from '@kerykes/notifications';

import { asMember, createApp } from './app.js';
import type { FakeDirectory } from './fake-directory.js';
import type { FakeEmailSender } from './fake-email.js';

const OWNER = '0193a1b2-c3d4-7e5f-8a9b-00000000000a';
const VIEWER = '0193a1b2-c3d4-7e5f-8a9b-00000000000d';
const DAY = 24 * 60 * 60_000;

describe('Invitations (e2e)', () => {
  let app: INestApplication<App>;
  let directory: FakeDirectory;
  let email: FakeEmailSender;
  let organizationId: string;

  beforeEach(async () => {
    ({ app, directory, email } = await createApp());
    organizationId = uuidv7();
    directory.organizations.set(organizationId, 'Acme');
    directory.members.set(organizationId, [
      { membershipId: uuidv7(), sub: OWNER, roles: ['owner'] },
      { membershipId: uuidv7(), sub: VIEWER, roles: ['viewer'] },
    ]);
    directory.users.set(OWNER, {
      displayName: 'Olga',
      email: 'olga@example.com',
      status: 'active',
    });
    directory.users.set(VIEWER, {
      displayName: 'Vic',
      email: 'vic@example.com',
      status: 'active',
    });
  });

  afterEach(async () => {
    await app.close();
  });

  function event<P>(eventType: string, payload: P): DomainEvent<P> {
    return {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId,
      projectId: null,
      actor: null,
      payload,
    } as DomainEvent<P>;
  }

  const deliver = (e: DomainEvent<unknown>) =>
    app.get(EventInbox).receive('polis', e as DomainEvent);

  /** Polis invited a person; `invitee` is what Polis says about them when asked. */
  async function invite(
    options: { expiresAt?: Date; invitedBy?: string } = {},
  ): Promise<{ invitationId: string; personId: string }> {
    const invitationId = uuidv7();
    const personId = uuidv7();
    directory.invitees.set(personId, {
      email: 'new@example.com',
      invitation: { id: invitationId, status: 'pending' },
    });
    await deliver(
      event('person-invitation.created', {
        invitationId,
        personId,
        role: 'member',
        invitedBy: options.invitedBy ?? OWNER,
        expiresAt: (
          options.expiresAt ?? new Date(Date.now() + 30 * DAY)
        ).toISOString(),
      }),
    );
    return { invitationId, personId };
  }

  const invitationEmails = () =>
    app
      .get(DataSource)
      .query(
        'SELECT status, attempts, reason FROM invitation_emails ORDER BY created_at',
      ) as Promise<
      { status: string; attempts: number; reason: string | null }[]
    >;

  const inbox = async (sub: string, roles: ['owner'] | ['viewer']) =>
    (
      await (
        await asMember(app, organizationId, roles, { sub })
      )
        .get(`/v1/organizations/${organizationId}/notifications`)
        .expect(200)
    ).body.items as {
      type: string;
      title: string;
      body: string;
      link: string;
    }[];

  it('emails the invited address once, naming the organization and the role', async () => {
    const created = await invite();
    // Redelivered under another event ID: still one email.
    await deliver(
      event('person-invitation.created', {
        invitationId: created.invitationId,
        personId: created.personId,
        role: 'member',
        invitedBy: OWNER,
        expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
      }),
    );

    expect(await app.get(EmailDispatcher).tick()).toBe(1);
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]).toMatchObject({
      to: 'new@example.com',
      subject: "[Aether-os] You're invited to join Acme",
    });
    expect(email.sent[0].text).toContain(
      "You've been invited to join Acme on Aether-os as",
    );
    expect(email.sent[0].text).toContain('https://iris.test/');
    expect(await invitationEmails()).toEqual([
      { status: 'sent', attempts: 1, reason: null },
    ]);
    expect(await app.get(EmailDispatcher).tick()).toBe(0);
  });

  it('sends nothing for an invitation no longer pending, a person gone or one expired', async () => {
    const revoked = await invite();
    directory.invitees.set(revoked.personId, {
      email: 'new@example.com',
      invitation: { id: revoked.invitationId, status: 'revoked' },
    });
    const gone = await invite();
    directory.invitees.delete(gone.personId);
    await invite({ expiresAt: new Date(Date.now() - 1_000) });

    expect(await app.get(EmailDispatcher).tick()).toBe(3);
    expect(email.sent).toEqual([]);
    expect(
      (await invitationEmails()).map((row) => [row.status, row.reason]),
    ).toEqual([
      ['skipped', 'the invitation is no longer pending'],
      ['skipped', 'the person is gone'],
      ['skipped', 'the invitation expired'],
    ]);
  });

  it('tries again after a failure, and waits while Polis is down', async () => {
    await invite();
    const dispatcher = app.get(EmailDispatcher);
    const start = Date.now();
    email.failures = 1;
    await dispatcher.tick(new Date(start));
    expect(await invitationEmails()).toEqual([
      { status: 'pending', attempts: 1, reason: 'SMTP server said no' },
    ]);
    // The test app's backoff is short; the lease no longer holds it either.
    directory.down = true;
    await dispatcher.tick(new Date(start + 10 * 60_000));
    expect((await invitationEmails())[0]).toMatchObject({
      status: 'pending',
      attempts: 2,
    });
    directory.down = false;
    await dispatcher.tick(new Date(start + 20 * 60_000));
    expect(email.sent.map((m) => m.to)).toEqual(['new@example.com']);
  });

  it('tells the inviter when the person joins or the invitation expires', async () => {
    const accepted = await invite();
    await deliver(
      event('person-invitation.accepted', {
        invitationId: accepted.invitationId,
        personId: accepted.personId,
        userId: uuidv7(),
        role: 'member',
        invitedBy: OWNER,
        membershipId: uuidv7(),
      }),
    );
    const expired = await invite();
    await deliver(
      event('person-invitation.expired', {
        invitationId: expired.invitationId,
        personId: expired.personId,
        invitedBy: OWNER,
      }),
    );
    // An inviter who may no longer invite people is told nothing.
    await deliver(
      event('person-invitation.expired', {
        invitationId: uuidv7(),
        personId: uuidv7(),
        invitedBy: VIEWER,
      }),
    );

    const items = await inbox(OWNER, ['owner']);
    expect(items.map((item) => item.type).sort()).toEqual([
      'invitation_accepted',
      'invitation_expired',
    ]);
    expect(
      items.every((i) => i.link === `/orgs/${organizationId}/members`),
    ).toBe(true);
    expect(await inbox(VIEWER, ['viewer'])).toEqual([]);
  });
});
