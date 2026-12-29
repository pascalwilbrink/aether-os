import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { ConversationCollector, RoomTranscription } from '@synaxis/media';

import { asMember, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import type { FakeRoomRecordingStorage } from './fake-room-storage.js';
import type { FakeTranscriber } from './fake-rooms.js';
import { tokens } from './tokens.js';

interface Transcript {
  id: string;
  channelId: string;
  botId: string | null;
  kind: string;
  provider: string;
  status: string;
  current: boolean;
  segmentCount: number;
  speakers: {
    speakerKey: string;
    label: string;
    participantId: string | null;
  }[];
}

describe('Rooms transcribed by Echo (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let transcriber: FakeTranscriber;
  let staging: FakeRoomRecordingStorage;
  let orgId: string;
  let projectId: string;

  beforeEach(async () => {
    ({ app, polis, transcriber, staging } = await createApp());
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
  const transcription = () => app.get(RoomTranscription);
  const collector = () => app.get(ConversationCollector);
  const later = (ms: number) => new Date(Date.now() + ms);

  async function liveRoom() {
    const ada = polis.person(orgId, 'Ada Lovelace', 'user-ada');
    const created = await (
      await as()
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({
        title: 'Design review',
        projectId,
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
    const participant = (
      started.body.participants as { id: string; kind: string }[]
    ).find((p) => p.kind === 'person') as { id: string };
    return {
      id,
      channelId: started.body.channels[0].id as string,
      roomName: started.body.channels[0].roomName as string,
      participantId: participant.id,
    };
  }

  const echo = async () =>
    request
      .agent(app.getHttpServer())
      .set(
        'authorization',
        `Bearer ${await tokens.service('echo', ['platform:manage'])}`,
      );

  const post = async (
    m: { id: string; channelId: string },
    body: Record<string, unknown>,
    expected = 200,
  ) =>
    (await echo())
      .post(`${meetingUrl(m.id)}/channels/${m.channelId}/live-segments`)
      .send(body)
      .expect(expected);

  const transcripts = async (meetingId: string) =>
    (await (await as()).get(`${meetingUrl(meetingId)}/transcripts`).expect(200))
      .body.items as Transcript[];

  const endMeeting = async (meetingId: string) =>
    (await as())
      .post(`${meetingUrl(meetingId)}/transitions`)
      .send({ action: 'end' })
      .expect(200);

  it('asks Echo to listen, keeps its batches once, and makes the final transcript when the room closes', async () => {
    const m = await liveRoom();

    await transcription().tick();
    expect(transcriber.started).toHaveLength(1);
    const [asked] = transcriber.started;
    expect(asked).toMatchObject({
      organizationId: orgId,
      meetingId: m.id,
      channelId: m.channelId,
      room: {
        url: 'wss://rooms.test',
        name: m.roomName,
        token: `listen-token-for-transcriber:${asked.transcriptionId}`,
      },
      language: null,
    });
    // Asked once while its lease runs.
    await transcription().tick(later(30_000));
    expect(transcriber.started).toHaveLength(1);

    const batch = {
      transcriptionId: asked.transcriptionId,
      batch: 0,
      language: 'en',
      segments: [
        {
          identity: `participant:${m.participantId}`,
          name: 'Ada',
          startMs: 1_000,
          endMs: 2_500,
          text: 'Shall we start with the agenda?',
        },
        {
          identity: 'participant:00000000-0000-0000-0000-000000000000',
          name: 'Someone else',
          startMs: 3_000,
          endMs: 4_000,
          text: 'Yes.',
        },
      ],
    };
    const first = await post(m, batch);
    expect(first.body).toMatchObject({ active: true, kept: 2 });
    expect(new Date(first.body.leaseExpiresAt).getTime()).toBeGreaterThan(
      Date.now(),
    );
    // The same batch again adds nothing.
    expect((await post(m, batch)).body).toMatchObject({ kept: 0 });
    // A heartbeat.
    expect(
      (
        await post(m, {
          transcriptionId: asked.transcriptionId,
          batch: 1,
          segments: [],
        })
      ).body,
    ).toMatchObject({ active: true, kept: 0 });

    const [live] = await transcripts(m.id);
    expect(live).toMatchObject({
      channelId: m.channelId,
      botId: null,
      kind: 'live',
      provider: 'echo',
      status: 'processing',
      segmentCount: 2,
    });
    expect(live.speakers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          speakerKey: `participant:${m.participantId}`,
          label: 'Ada Lovelace',
          participantId: m.participantId,
        }),
        expect.objectContaining({ label: 'Someone else', participantId: null }),
      ]),
    );

    // The room closes: Echo is told to stop, its last batch still kept.
    await endMeeting(m.id);
    await transcription().tick();
    expect(transcriber.stopped).toEqual([asked.transcriptionId]);
    expect(
      (
        await post(m, {
          transcriptionId: asked.transcriptionId,
          batch: 2,
          segments: [
            {
              identity: `participant:${m.participantId}`,
              startMs: 5_000,
              endMs: 6_000,
              text: 'Thanks, everyone.',
            },
          ],
        })
      ).body,
    ).toMatchObject({ active: false, kept: 1, leaseExpiresAt: null });

    // Not before the grace period.
    await collector().tick();
    expect((await transcripts(m.id)).map((t) => t.kind)).toEqual(['live']);
    await collector().tick(later(31_000));
    const [final] = await transcripts(m.id);
    expect(await transcripts(m.id)).toHaveLength(1);
    expect(final).toMatchObject({
      kind: 'final',
      provider: 'echo',
      status: 'final',
      current: true,
      segmentCount: 3,
    });
    const segments = await (
      await as()
    )
      .get(`${meetingUrl(m.id)}/transcripts/${final.id}/segments`)
      .expect(200);
    expect(
      (segments.body.items as { text: string }[]).map((s) => s.text),
    ).toEqual(['Shall we start with the agenda?', 'Yes.', 'Thanks, everyone.']);

    // Collected: a late batch is refused.
    expect(
      (
        await post(m, {
          transcriptionId: asked.transcriptionId,
          batch: 3,
          segments: [],
        })
      ).body,
    ).toMatchObject({ active: false, kept: 0 });
  });

  it('asks again when the lease lapses, and refuses the old transcription', async () => {
    const m = await liveRoom();
    await transcription().tick();
    const [old] = transcriber.started;

    await transcription().tick(later(61_000));
    expect(transcriber.started).toHaveLength(2);
    expect(transcriber.stopped).toEqual([old.transcriptionId]);
    const [, current] = transcriber.started;
    expect(current.transcriptionId).not.toBe(old.transcriptionId);

    expect(
      (
        await post(m, {
          transcriptionId: old.transcriptionId,
          batch: 0,
          segments: [
            {
              identity: `participant:${m.participantId}`,
              startMs: 0,
              endMs: 1,
              text: 'Lost',
            },
          ],
        })
      ).body,
    ).toEqual({ active: false, kept: 0, leaseExpiresAt: null });
    expect(await transcripts(m.id)).toEqual([]);
  });

  it('tries Echo again with backoff while it is down', async () => {
    const m = await liveRoom();
    transcriber.next = 'down';
    await transcription().tick();
    await transcription().tick(later(5_000));
    expect(transcriber.started).toHaveLength(0);

    transcriber.next = 'ok';
    await transcription().tick(later(11_000));
    expect(transcriber.started).toHaveLength(1);
    expect(transcriber.started[0].channelId).toBe(m.channelId);
  });

  it('leaves no transcript for a room nobody was heard in', async () => {
    const m = await liveRoom();
    await transcription().tick();
    await endMeeting(m.id);
    await transcription().tick();
    await collector().tick(later(31_000));
    expect(await transcripts(m.id)).toEqual([]);
  });

  it('takes batches only from platform services, for a room of the organization', async () => {
    const m = await liveRoom();
    await transcription().tick();
    const body = {
      transcriptionId: transcriber.started[0].transcriptionId,
      batch: 0,
      segments: [],
    };
    await (
      await as()
    )
      .post(`${meetingUrl(m.id)}/channels/${m.channelId}/live-segments`)
      .send(body)
      .expect(403);
    const other = polis.organization();
    await (
      await echo()
    )
      .post(
        `/v1/organizations/${other}/meetings/${m.id}/channels/${m.channelId}/live-segments`,
      )
      .send(body)
      .expect(404);
  });
});
