import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { RoomRecorder, ROOM_RECORDING_ATTEMPTS } from '@synaxis/media';

import { asMember, createApp } from './app.js';
import type { FakeMediaFiles } from './fake-bots.js';
import type { FakePolis } from './fake-polis.js';
import type { FakeRoomRecordingStorage } from './fake-room-storage.js';
import type { FakeRooms } from './fake-rooms.js';

interface Recording {
  id: string;
  channelId: string;
  botId: string | null;
  medium: string;
  format: string | null;
  provider: string;
  status: string;
  failure: string | null;
  sizeBytes: number | null;
}

describe('Rooms recorded (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let rooms: FakeRooms;
  let files: FakeMediaFiles;
  let staging: FakeRoomRecordingStorage;
  let orgId: string;
  let projectId: string;

  beforeEach(async () => {
    ({ app, polis, rooms, files, staging } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
  });

  afterEach(async () => {
    await app.close();
    await staging.close();
  });

  const as = () =>
    asMember(app, orgId, ['member'], {
      sub: 'user-ada',
      projectRoles: { [projectId]: 'editor' },
    });
  const meetingUrl = (id: string) =>
    `/v1/organizations/${orgId}/meetings/${id}`;
  const recorder = () => app.get(RoomRecorder);
  const later = (ms: number) => new Date(Date.now() + ms);

  async function allow(maxRetention: 'transcript' | 'audio' | 'video') {
    await (
      await asMember(app, orgId, ['admin'], { sub: 'admin' })
    )
      .put(`/v1/organizations/${orgId}/meeting-settings`)
      .send({ maxRetention, externalParticipants: false, botName: 'Notes' })
      .expect(200);
  }

  async function liveRoom(retention: 'transcript' | 'audio' | 'video') {
    const ada = polis.person(orgId, 'Ada Lovelace', 'user-ada');
    const created = await (
      await as()
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({
        title: 'Design review',
        projectId,
        retention,
        participants: [{ kind: 'person', personId: ada }],
        channels: [{ medium: 'aether_room' }],
      })
      .expect(201);
    const id = created.body.id as string;
    const started = await (
      await as()
    )
      .post(`${meetingUrl(id)}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    return {
      id,
      channelId: started.body.channels[0].id as string,
      roomName: started.body.channels[0].roomName as string,
    };
  }

  const recordings = async (meetingId: string) =>
    (await (await as()).get(`${meetingUrl(meetingId)}/recordings`).expect(200))
      .body.items as Recording[];

  const endMeeting = async (meetingId: string) =>
    (await as())
      .post(`${meetingUrl(meetingId)}/transitions`)
      .send({ action: 'end' })
      .expect(200);

  const webhook = (body: unknown) =>
    request(app.getHttpServer())
      .post('/v1/livekit/webhook')
      .set('content-type', 'application/webhook+json')
      .set('authorization', 'Bearer signed')
      .send(JSON.stringify(body))
      .expect(204);

  it('records a room with video, and keeps it in Loculus once LiveKit says it ended', async () => {
    await allow('video');
    const m = await liveRoom('video');

    await recorder().tick();
    const [started] = [...rooms.recordings.values()];
    expect(started).toMatchObject({
      roomName: m.roomName,
      audioOnly: false,
    });
    expect(started.key).toMatch(
      new RegExp(`^rooms/${orgId}/${m.id}/[0-9a-f-]+\\.mp4$`),
    );
    expect(await recordings(m.id)).toEqual([
      expect.objectContaining({
        channelId: m.channelId,
        botId: null,
        medium: 'video',
        format: 'mp4',
        provider: 'livekit',
        status: 'processing',
      }),
    ]);
    // Once only, however often it runs.
    await recorder().tick(later(60_000));
    expect(rooms.recordings.size).toBe(1);

    // The meeting ends: the room closes, egress writes the file.
    await endMeeting(m.id);
    staging.objects.set(started.key, Buffer.from('video bytes'));
    started.state = { status: 'complete' };
    await webhook({ egressEnded: 'EG_1' });
    await recorder().tick();

    const [kept] = await recordings(m.id);
    expect(kept).toMatchObject({ status: 'available', sizeBytes: 11 });
    const [file] = [...files.files.values()];
    expect(file).toMatchObject({
      organizationId: orgId,
      contentType: 'video/mp4',
      fileName: `video-room-${m.channelId}.mp4`,
    });
    expect(file.bytes.toString()).toBe('video bytes');
    expect(staging.removed).toEqual([started.key]);
    const download = await (
      await as()
    )
      .get(`${meetingUrl(m.id)}/recordings/${kept.id}/download`)
      .expect(200);
    expect(download.body.url).toMatch(/^https:\/\/files\.test\//);
  });

  it('records audio only when that is what the meeting keeps, and nothing for a transcript', async () => {
    await allow('audio');
    const audio = await liveRoom('audio');
    const words = await liveRoom('transcript');
    await recorder().tick();
    expect([...rooms.recordings.values()]).toEqual([
      expect.objectContaining({ roomName: audio.roomName, audioOnly: true }),
    ]);
    expect((await recordings(audio.id))[0]).toMatchObject({
      medium: 'audio',
      format: 'ogg',
    });
    expect(await recordings(words.id)).toEqual([]);
  });

  it('finds a recording that ended without a webhook, and records a failed egress', async () => {
    await allow('audio');
    const m = await liveRoom('audio');
    await recorder().tick();
    const [started] = [...rooms.recordings.values()];
    await endMeeting(m.id);
    started.state = { status: 'failed', error: 'Chrome crashed' };
    // No webhook: looked at again within ten minutes.
    await recorder().tick(later(11 * 60_000));
    expect((await recordings(m.id))[0]).toMatchObject({
      status: 'failed',
      failure: "LiveKit's egress: Chrome crashed",
    });
    expect(staging.removed).toEqual([started.key]);
  });

  it('retries starting a recording, then gives it up; a room closed first is never recorded', async () => {
    await allow('audio');
    const m = await liveRoom('audio');
    rooms.nextRecording = 'down';
    let now = Date.now();
    for (let attempt = 0; attempt < ROOM_RECORDING_ATTEMPTS; attempt++) {
      await recorder().tick(new Date(now));
      now += 60 * 60_000;
    }
    expect(rooms.recordings.size).toBe(0);
    expect((await recordings(m.id))[0]).toMatchObject({
      status: 'failed',
      failure: 'Egress is down',
    });

    rooms.nextRecording = 'ok';
    const next = await liveRoom('audio');
    await recorder().tick(new Date(now));
    expect(rooms.recordings.size).toBe(1);
    const other = await liveRoom('audio');
    await (
      await as()
    )
      .post(`/v1/organizations/${orgId}/meetings/${other.id}/transitions`)
      .send({ action: 'end' });
    // Enrolled while live? It ended before the recorder ran: nothing made.
    await recorder().tick(new Date(now));
    expect(await recordings(other.id)).toEqual([]);
    expect((await recordings(next.id))[0].status).toBe('processing');
  });
});
