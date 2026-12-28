import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@synaxis/core';
import { MeetingChangesService } from '@synaxis/meetings';

import { asMember, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';
import { tokens } from './tokens.js';

describe('Meetings (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
  });

  afterEach(async () => {
    await app.close();
  });

  const editor = () =>
    asMember(app, orgId, ['member'], {
      sub: 'user-editor',
      projectRoles: { [projectId]: 'editor' },
    });
  const viewer = () =>
    asMember(app, orgId, ['viewer'], {
      sub: 'user-viewer',
      projectRoles: { [projectId]: 'viewer' },
    });
  const meetings = () => `/v1/organizations/${orgId}/meetings`;

  const createProjectMeeting = async (body: Record<string, unknown> = {}) => {
    const response = await (
      await editor()
    )
      .post(meetings())
      .send({ title: 'Planning', projectId, ...body })
      .expect(201);
    return response.body as {
      id: string;
      version: number;
      participants: {
        id: string;
        kind: string;
        role: string;
        status: string;
      }[];
      channels: { id: string; status: string; platform: string }[];
      status: string;
    };
  };

  it("schedules a project's meeting with participants and a call", async () => {
    const personId = polis.person(orgId, 'Ada Lovelace', 'user-ada');
    const response = await (
      await editor()
    )
      .post(meetings())
      .send({
        title: 'Release review',
        projectId,
        scheduledStart: '2027-01-05T09:00:00Z',
        scheduledEnd: '2027-01-05T10:00:00Z',
        timeZone: 'Europe/Amsterdam',
        agenda: [{ key: 'status', title: 'Where we are', minutes: 10 }],
        context: [{ kind: 'work_item', id: randomUUID(), title: 'Release' }],
        participants: [
          { kind: 'person', personId },
          {
            kind: 'agent',
            agentId: randomUUID(),
            displayName: 'Scribe',
            role: 'notetaker',
          },
        ],
        channels: [
          {
            medium: 'external_call',
            url: 'https://meet.google.com/abc-defg-hij',
          },
        ],
      })
      .expect(201);
    expect(response.headers.location).toBe(
      `/v1/organizations/${orgId}/meetings/${response.body.id}`,
    );
    expect(response.headers.etag).toBe('"1"');
    expect(response.body).toMatchObject({
      status: 'scheduled',
      projectId,
      organizerId: 'user-editor',
      retention: 'transcript',
      agenda: [{ key: 'status', notes: null, minutes: 10 }],
      channels: [{ status: 'pending', platform: 'google_meet' }],
    });
    expect(response.body.participants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'person',
          personId,
          subject: 'user-ada',
          displayName: 'Ada Lovelace',
          email: 'ada.lovelace@example.com',
          status: 'invited',
          role: 'attendee',
        }),
        expect.objectContaining({ kind: 'agent', role: 'notetaker' }),
      ]),
    );
    const types = (await outboxEvents(app)).map((e) => e.eventType);
    expect(types).toEqual([
      'meeting.created',
      'meeting.participant-added',
      'meeting.participant-added',
    ]);
    const created = (await outboxEvents(app))[0];
    expect(created.payload).toMatchObject({ participants: 2, channels: 1 });
    expect(JSON.stringify(created.payload)).not.toContain('example.com');
  });

  it('answers a repeated Idempotency-Key with the first meeting', async () => {
    const client = await editor();
    const first = await client
      .post(meetings())
      .set('idempotency-key', 'k-1')
      .send({ title: 'Once', projectId })
      .expect(201);
    const again = await client
      .post(meetings())
      .set('idempotency-key', 'k-1')
      .send({ title: 'Once', projectId })
      .expect(200);
    expect(again.body.id).toBe(first.body.id);
  });

  it('checks the content', async () => {
    const client = await editor();
    const response = await client
      .post(meetings())
      .send({
        title: 'Bad',
        projectId,
        scheduledStart: '2027-01-05T10:00:00Z',
        scheduledEnd: '2027-01-05T09:00:00Z',
        timeZone: 'Mars/Olympus',
        agenda: [
          { key: 'a', title: 'A' },
          { key: 'a', title: 'B' },
        ],
      })
      .expect(400);
    expect(
      response.body.errors.map((e: { pointer: string }) => e.pointer),
    ).toEqual(['/scheduledEnd', '/timeZone', '/agenda/1/key']);
    await client
      .post(meetings())
      .send({
        title: 'Call',
        projectId,
        channels: [{ medium: 'external_call', url: 'http://zoom.us/j/1' }],
      })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_CHANNEL_INVALID'));
  });

  it("keeps the organization's meetings apart, with a department and team", async () => {
    const departmentId = polis.department(orgId);
    const owner = await asMember(app, orgId, ['owner'], { sub: 'user-owner' });
    const meeting = await owner
      .post(meetings())
      .send({ title: 'All hands', departmentId })
      .expect(201);
    expect(meeting.body).toMatchObject({ projectId: null, departmentId });
    await owner
      .post(meetings())
      .send({ title: 'Nope', teamId: randomUUID() })
      .expect(400);
    await createProjectMeeting();

    const ownList = await owner.get(meetings()).expect(200);
    expect(ownList.body.items.map((m: { title: string }) => m.title)).toEqual([
      'All hands',
    ]);
    // A token limited to one project never reaches the organization's own.
    const task = await tokens.user({
      sub: 'svc',
      organizationId: orgId,
      roles: ['member'],
      projectRoles: { [projectId]: 'editor' },
      projectId,
    });
    await (
      await asMember(app, orgId, ['member'])
    )
      .set('authorization', `Bearer ${task}`)
      .get(meetings())
      .expect(403);
    // A viewer of the organization reads its meetings, but can't schedule one.
    const orgViewer = await asMember(app, orgId, ['viewer'], { sub: 'v' });
    await orgViewer.get(`${meetings()}/${meeting.body.id}`).expect(200);
    await orgViewer.post(meetings()).send({ title: 'No' }).expect(403);
  });

  it('lists soonest first, filtered and paged', async () => {
    for (const [title, start] of [
      ['Later', '2027-03-01T09:00:00Z'],
      ['Sooner', '2027-02-01T09:00:00Z'],
      ['Soonest', '2027-01-01T09:00:00Z'],
    ]) {
      await createProjectMeeting({ title, scheduledStart: start });
    }
    const client = await viewer();
    const first = await client
      .get(meetings())
      .query({ projectId, limit: 2 })
      .expect(200);
    expect(first.body.items.map((m: { title: string }) => m.title)).toEqual([
      'Soonest',
      'Sooner',
    ]);
    const second = await client
      .get(meetings())
      .query({ projectId, limit: 2, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body).toMatchObject({
      items: [{ title: 'Later' }],
      nextCursor: null,
    });
    const ranged = await client
      .get(meetings())
      .query({
        projectId,
        from: '2027-01-15T00:00:00Z',
        to: '2027-02-15T00:00:00Z',
      })
      .expect(200);
    expect(ranged.body.items.map((m: { title: string }) => m.title)).toEqual([
      'Sooner',
    ]);
    // A cursor is bound to its filters.
    await client
      .get(meetings())
      .query({ projectId, status: 'live', cursor: first.body.nextCursor })
      .expect(400);
  });

  it('enforces project permissions', async () => {
    const meeting = await createProjectMeeting();
    await (await viewer()).get(`${meetings()}/${meeting.id}`).expect(200);
    await (
      await viewer()
    )
      .post(`${meetings()}/${meeting.id}/transitions`)
      .send({ action: 'start' })
      .expect(403);
    // No role in the project: the meeting isn't there.
    await (
      await asMember(app, orgId, ['member'], { sub: 'outsider' })
    )
      .get(`${meetings()}/${meeting.id}`)
      .expect(404);
    // Another organization's meeting isn't there either.
    const other = polis.organization();
    await (
      await asMember(app, other, ['owner'])
    )
      .get(`/v1/organizations/${other}/meetings/${meeting.id}`)
      .expect(404);
  });

  it('starts, ends and refuses changes after', async () => {
    const meeting = await createProjectMeeting({
      channels: [
        { medium: 'external_call', url: 'https://us02web.zoom.us/j/1' },
      ],
    });
    const client = await editor();
    const url = `${meetings()}/${meeting.id}`;
    const started = await client
      .post(`${url}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    expect(started.body).toMatchObject({
      status: 'live',
      channels: [{ status: 'live', platform: 'zoom' }],
    });
    expect(started.body.startedAt).not.toBeNull();
    // A call added while it's live is live at once.
    const added = await client
      .post(`${url}/channels`)
      .send({ medium: 'external_call', url: 'https://teams.microsoft.com/l/1' })
      .expect(201);
    expect(
      added.body.channels.map((c: { status: string }) => c.status),
    ).toEqual(['live', 'live']);
    await client
      .post(`${url}/transitions`)
      .send({ action: 'cancel' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_INVALID_TRANSITION'));
    const ended = await client
      .post(`${url}/transitions`)
      .send({ action: 'end' })
      .expect(200);
    expect(
      ended.body.channels.map((c: { status: string }) => c.status),
    ).toEqual(['ended', 'ended']);
    await client
      .put(url)
      .send({ title: 'Too late', retention: 'transcript' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_CLOSED'));
    const types = (await outboxEvents(app)).map((e) => e.eventType);
    expect(types).toEqual([
      'meeting.created',
      'meeting.started',
      'meeting.changed',
      'meeting.ended',
    ]);
  });

  it('updates with If-Match', async () => {
    const meeting = await createProjectMeeting();
    const client = await editor();
    const url = `${meetings()}/${meeting.id}`;
    const updated = await client
      .put(url)
      .set('if-match', '"1"')
      .send({ title: 'Planning, again', retention: 'transcript' })
      .expect(200);
    expect(updated.body.version).toBe(2);
    await client
      .put(url)
      .set('if-match', '"1"')
      .send({ title: 'Stale', retention: 'transcript' })
      .expect(412);
    // Nothing changed: nothing new.
    const same = await client
      .put(url)
      .send({ title: 'Planning, again', retention: 'transcript' })
      .expect(200);
    expect(same.body.version).toBe(2);
  });

  it('keeps participants by the rules', async () => {
    const meeting = await createProjectMeeting();
    const client = await editor();
    const url = `${meetings()}/${meeting.id}/participants`;
    // Guests need the organization's setting.
    await client
      .post(url)
      .send({ kind: 'guest', displayName: 'Grace', email: 'grace@example.org' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_EXTERNAL_NOT_ALLOWED'));
    await (
      await asMember(app, orgId, ['admin'], { sub: 'admin' })
    )
      .put(`/v1/organizations/${orgId}/meeting-settings`)
      .send({
        maxRetention: 'audio',
        externalParticipants: true,
        botName: 'Notes',
      })
      .expect(200);
    const withGuest = await client
      .post(url)
      .send({ kind: 'guest', displayName: 'Grace', email: 'Grace@example.org' })
      .expect(201);
    const guest = withGuest.body.participants[0];
    expect(guest).toMatchObject({ kind: 'guest', email: 'grace@example.org' });
    await client
      .post(url)
      .send({
        kind: 'guest',
        displayName: 'Grace again',
        email: 'grace@example.org',
      })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_PARTICIPANT_INVALID'));
    // An unknown person, and a second council, are refused.
    await client
      .post(url)
      .send({ kind: 'person', personId: randomUUID() })
      .expect(409);
    await client
      .post(url)
      .send({ kind: 'council', councilId: randomUUID(), displayName: 'Board' })
      .expect(201);
    await client
      .post(url)
      .send({ kind: 'council', councilId: randomUUID(), displayName: 'Other' })
      .expect(409);
    const accepted = await client
      .put(`${url}/${guest.id}`)
      .send({ role: 'observer', status: 'accepted' })
      .expect(200);
    expect(
      accepted.body.participants.find((p: { id: string }) => p.id === guest.id),
    ).toMatchObject({ role: 'observer', status: 'accepted' });
    const removed = await client.delete(`${url}/${guest.id}`).expect(200);
    expect(
      removed.body.participants.find((p: { id: string }) => p.id === guest.id)
        .status,
    ).toBe('removed');
    await client.delete(`${url}/${guest.id}`).expect(404);
    // Added again, the same row comes back.
    const back = await client
      .post(url)
      .send({ kind: 'guest', displayName: 'Grace', email: 'grace@example.org' })
      .expect(201);
    expect(
      back.body.participants.find((p: { id: string }) => p.id === guest.id)
        .status,
    ).toBe('invited');
    const types = (await outboxEvents(app)).map((e) => e.eventType);
    expect(types.filter((t) => t.startsWith('meeting.participant'))).toEqual([
      'meeting.participant-added',
      'meeting.participant-added',
      'meeting.participant-removed',
      'meeting.participant-added',
    ]);
  });

  it("holds retention to the organization's settings", async () => {
    const client = await editor();
    await client
      .post(meetings())
      .send({ title: 'Recorded', projectId, retention: 'video' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_RETENTION_EXCEEDED'));
    const settingsUrl = `/v1/organizations/${orgId}/meeting-settings`;
    const defaults = await client.get(settingsUrl).expect(200);
    expect(defaults.body).toEqual({
      organizationId: orgId,
      maxRetention: 'transcript',
      externalParticipants: false,
      botName: 'Aether-os notes',
      version: 0,
    });
    // Members can't change them.
    await client
      .put(settingsUrl)
      .send({
        maxRetention: 'video',
        externalParticipants: false,
        botName: 'x',
      })
      .expect(403);
    const admin = await asMember(app, orgId, ['admin'], { sub: 'admin' });
    await admin
      .put(settingsUrl)
      .set('if-match', '"0"')
      .send({
        maxRetention: 'video',
        externalParticipants: false,
        botName: 'x',
      })
      .expect(200)
      .expect('etag', '"1"');
    await client
      .post(meetings())
      .send({ title: 'Recorded', projectId, retention: 'video' })
      .expect(201);
    const events = await outboxEvents(app);
    expect(events[0]).toMatchObject({
      eventType: 'meeting-settings.changed',
      aggregateId: orgId,
      payload: { maxRetention: 'video', externalParticipants: false },
    });
  });

  it('refuses writes in an archived project', async () => {
    const archived = polis.project(orgId, 'archived');
    await (
      await asMember(app, orgId, ['member'], {
        sub: 'e',
        projectRoles: { [archived]: 'editor' },
      })
    )
      .post(meetings())
      .send({ title: 'Archived', projectId: archived })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('PROJECT_ARCHIVED'));
  });

  it('streams changes and resumes after the last one seen', async () => {
    const meeting = await createProjectMeeting();
    const changes = app.get(MeetingChangesService);
    await changes.poll();
    const server = app.getHttpServer() as http.Server;
    if (!server.listening) {
      await new Promise<void>((resolve) => server.listen(0, resolve));
    }
    const { port } = server.address() as AddressInfo;
    const token = await tokens.user({
      sub: 'user-viewer',
      organizationId: orgId,
      roles: ['viewer'],
      projectRoles: { [projectId]: 'viewer' },
    });
    const read = (lastEventId?: string) => {
      const frames: string[] = [];
      let request: http.ClientRequest;
      const opened = new Promise<void>((resolve, reject) => {
        request = http.get(
          {
            port,
            path: `/v1/organizations/${orgId}/meetings/${meeting.id}/stream`,
            headers: {
              authorization: `Bearer ${token}`,
              ...(lastEventId ? { 'last-event-id': lastEventId } : {}),
            },
          },
          (response) => {
            expect(response.headers['content-type']).toContain(
              'text/event-stream',
            );
            response.setEncoding('utf8');
            let buffer = '';
            response.on('data', (chunk: string) => {
              buffer += chunk;
              const parts = buffer.split('\n\n');
              buffer = parts.pop() ?? '';
              frames.push(...parts.filter((p) => !p.startsWith(':')));
            });
            resolve();
          },
        );
        request.on('error', reject);
      });
      return { frames, opened, close: () => request.destroy() };
    };
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 100 && !check(); i++) {
        await changes.poll();
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(check()).toBe(true);
    };

    const stream = read();
    await stream.opened;
    await until(() => stream.frames.length === 1);
    expect(stream.frames[0]).toMatch(/^event: meeting\ndata: /);
    const client = await editor();
    await client
      .post(`${meetings()}/${meeting.id}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    await until(() => stream.frames.length === 2);
    const [, live] = stream.frames;
    const id = /^id: (\d+)/.exec(live)?.[1];
    expect(id).toBeDefined();
    expect(JSON.parse(live.split('data: ')[1])).toMatchObject({
      status: 'live',
    });
    stream.close();

    await client
      .post(`${meetings()}/${meeting.id}/transitions`)
      .send({ action: 'end' })
      .expect(200);
    const resumed = read(id);
    await resumed.opened;
    await until(() => resumed.frames.length === 1);
    expect(JSON.parse(resumed.frames[0].split('data: ')[1])).toMatchObject({
      status: 'ended',
    });
    resumed.close();
  });

  it("purges a deleted project's meetings", async () => {
    const meeting = await createProjectMeeting({
      participants: [
        { kind: 'agent', agentId: randomUUID(), displayName: 'A' },
      ],
    });
    await app.get(EventInbox).receive('polis', {
      eventId: uuidv7(),
      eventType: 'project.deleted',
      schemaVersion: 1,
      aggregateId: projectId,
      aggregateVersion: 3,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: { organizationId: orgId, projectId },
    } as DomainEvent);
    const db = app.get(DataSource);
    const count = async (table: string) =>
      Number((await db.query(`SELECT COUNT(*) AS n FROM ${table}`))[0].n);
    expect(await count('meetings')).toBe(0);
    expect(await count('meeting_participants')).toBe(0);
    expect(await count('meeting_changes')).toBe(0);
    expect(meeting.id).toBeDefined();
  });
});
