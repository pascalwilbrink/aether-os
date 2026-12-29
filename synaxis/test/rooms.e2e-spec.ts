import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { asMember, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import type { FakeRooms } from './fake-rooms.js';

describe('Rooms (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let rooms: FakeRooms;
  let orgId: string;
  let projectId: string;

  beforeEach(async () => {
    ({ app, polis, rooms } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
  });

  afterEach(async () => {
    await app.close();
  });

  const as = (sub: string, role: 'editor' | 'viewer' = 'editor') =>
    asMember(app, orgId, ['member'], {
      sub,
      projectRoles: { [projectId]: role },
    });
  const meetingUrl = (id: string) =>
    `/v1/organizations/${orgId}/meetings/${id}`;

  async function meetingWithRoom() {
    const ada = polis.person(orgId, 'Ada Lovelace', 'user-ada');
    const created = await (
      await as('user-ada')
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({
        title: 'Standup',
        projectId,
        participants: [{ kind: 'person', personId: ada }],
        channels: [{ medium: 'aether_room' }],
      })
      .expect(201);
    return created.body as {
      id: string;
      channels: { id: string; status: string; roomName: string | null }[];
      participants: { id: string; displayName: string; kind: string }[];
    };
  }

  const webhook = (body: unknown, auth = 'Bearer signed') =>
    request(app.getHttpServer())
      .post('/v1/livekit/webhook')
      .set('content-type', 'application/webhook+json')
      .set('authorization', auth)
      .send(JSON.stringify(body));

  it('opens the room when the meeting starts, lets its people in, records who came, and closes it', async () => {
    const m = await meetingWithRoom();
    const room = m.channels[0];
    expect(room).toMatchObject({ status: 'pending', roomName: null });
    const ada = m.participants.find((p) => p.displayName === 'Ada Lovelace')!;
    const join = () =>
      as('user-ada').then((c) =>
        c.post(`${meetingUrl(m.id)}/channels/${room.id}/join`),
      );
    // Not before the meeting starts.
    expect((await join()).body.code).toBe('MEETING_CHANNEL_INVALID');

    // LiveKit down: the meeting doesn't start.
    rooms.next = 'down';
    await (
      await as('user-ada')
    )
      .post(`${meetingUrl(m.id)}/transitions`)
      .send({ action: 'start' })
      .expect(503);
    rooms.next = 'ok';
    const started = await (
      await as('user-ada')
    )
      .post(`${meetingUrl(m.id)}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    const roomName = `synaxis-${room.id}`;
    expect(started.body.channels[0]).toMatchObject({
      status: 'live',
      roomName,
    });
    expect([...rooms.opened]).toEqual([roomName]);

    const joined = await join();
    expect(joined.status).toBe(200);
    expect(joined.body).toMatchObject({
      url: 'wss://rooms.test',
      token: `token-for-participant:${ada.id}`,
      identity: `participant:${ada.id}`,
      roomName,
    });
    expect(rooms.tokens[0].name).toBe('Ada Lovelace');
    // Someone who isn't taking part may read the meeting, not join it.
    const other = await (
      await as('user-grace', 'viewer')
    )
      .post(`${meetingUrl(m.id)}/channels/${room.id}/join`)
      .expect(409);
    expect(other.body.code).toBe('MEETING_NOT_PARTICIPANT');

    // LiveKit's webhooks: unsigned refused, joins and leaves recorded once.
    const presence = {
      action: 'joined',
      roomName,
      identity: `participant:${ada.id}`,
      name: 'ada',
      at: '2026-12-29T10:00:00Z',
    };
    await webhook(presence, 'Bearer forged').expect(401);
    await webhook(presence).expect(204);
    await webhook(presence).expect(204);
    await webhook({
      ...presence,
      action: 'left',
      at: '2026-12-29T10:30:00Z',
    }).expect(204);
    await webhook({ ...presence, roomName: 'synaxis-elsewhere' }).expect(204);
    await webhook({ action: 'room_started' }).expect(204);
    const attendance = (
      await (
        await as('user-ada')
      )
        .get(`${meetingUrl(m.id)}/attendance`)
        .expect(200)
    ).body.items;
    expect(attendance).toEqual([
      expect.objectContaining({
        action: 'joined',
        participantId: ada.id,
        name: 'Ada Lovelace',
        channelId: room.id,
      }),
      expect.objectContaining({ action: 'left', participantId: ada.id }),
    ]);

    await (
      await as('user-ada')
    )
      .post(`${meetingUrl(m.id)}/transitions`)
      .send({ action: 'end' })
      .expect(200);
    expect(rooms.closed).toEqual([roomName]);
    expect((await join()).body.code).toBe('MEETING_CHANNEL_INVALID');
  });

  it('refuses a room with a link, a second room, and rooms where there are none', async () => {
    const m = await meetingWithRoom();
    const add = async (body: Record<string, unknown>) =>
      (await as('user-ada'))
        .post(`${meetingUrl(m.id)}/channels`)
        .send(body)
        .expect(409);
    expect(
      (await add({ medium: 'aether_room', url: 'https://x.test/r' })).body.code,
    ).toBe('MEETING_CHANNEL_INVALID');
    expect((await add({ medium: 'aether_room' })).body.detail).toMatch(
      /room already/,
    );
    rooms.available = false;
    const elsewhere = await (
      await as('user-ada')
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({
        title: 'No rooms',
        projectId,
        channels: [{ medium: 'aether_room' }],
      })
      .expect(409);
    expect(elsewhere.body.detail).toMatch(/aren't available/);
  });

  it('opens a room added to a live meeting at once, and closes one removed', async () => {
    const created = await (
      await as('user-ada')
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({ title: 'Ad hoc', projectId })
      .expect(201);
    const id = created.body.id as string;
    await (
      await as('user-ada')
    )
      .post(`${meetingUrl(id)}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    const added = await (
      await as('user-ada')
    )
      .post(`${meetingUrl(id)}/channels`)
      .send({ medium: 'aether_room' })
      .expect(201);
    const channel = added.body.channels[0];
    expect(channel).toMatchObject({
      status: 'live',
      roomName: `synaxis-${channel.id}`,
    });
    expect(rooms.opened.has(channel.roomName)).toBe(true);
    await (
      await as('user-ada')
    )
      .delete(`${meetingUrl(id)}/channels/${channel.id}`)
      .expect(200);
    expect(rooms.closed).toEqual([channel.roomName]);
  });
});
