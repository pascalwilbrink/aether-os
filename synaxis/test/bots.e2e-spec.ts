import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { BotDispatcher } from '@synaxis/bots';
import { EventInbox, type DomainEvent } from '@synaxis/core';
import { MediaCollector } from '@synaxis/media';

import { asMember, createApp } from './app.js';
import type { FakeBots, FakeMediaFiles } from './fake-bots.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

/** Serves the provider's media links: path → JSON or bytes. */
async function mediaServer(routes: Map<string, unknown>) {
  const server = http.createServer((req, res) => {
    const body = routes.get(req.url ?? '');
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    const bytes = Buffer.isBuffer(body)
      ? body
      : Buffer.from(JSON.stringify(body));
    res.writeHead(200, { 'content-length': bytes.length }).end(bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const word = (text: string, start: number, end: number) => ({
  text,
  start_timestamp: { relative: start },
  end_timestamp: { relative: end },
});

describe('Meeting bots and their media (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let bots: FakeBots;
  let files: FakeMediaFiles;
  let orgId: string;
  let projectId: string;

  beforeEach(async () => {
    ({ app, polis, bots, files } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    bots.connected.add(orgId);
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
  const meetingUrl = (id: string) =>
    `/v1/organizations/${orgId}/meetings/${id}`;

  const fromProxenos = (eventType: string, payload: Record<string, unknown>) =>
    app.get(EventInbox).receive('proxenos', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: String(payload.botId),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: { provider: 'recall', ...payload },
    } as DomainEvent);

  const status = (
    botId: string,
    meetingId: string,
    value: string,
    subCode: string | null = null,
  ) =>
    fromProxenos('meeting-bot.status-changed', {
      botId,
      meetingId,
      providerBotId: bots.providerIds.get(botId) ?? randomUUID(),
      status: value,
      code: value,
      subCode,
    });

  async function meeting(retention = 'transcript') {
    const ada = polis.person(orgId, 'Ada Lovelace', 'user-ada');
    const response = await (
      await editor()
    )
      .post(`/v1/organizations/${orgId}/meetings`)
      .send({
        title: 'Release review',
        projectId,
        retention,
        participants: [{ kind: 'person', personId: ada }],
        channels: [
          {
            medium: 'external_call',
            url: 'https://meet.google.com/abc-defg-hij',
          },
        ],
      })
      .expect(201);
    return response.body as {
      id: string;
      channels: { id: string }[];
      participants: { id: string; kind: string; displayName: string }[];
    };
  }

  const send = async (
    m: { id: string; channels: { id: string }[] },
    expected: number,
    key = 'key-1',
    body: Record<string, unknown> = {},
  ) => {
    const response = await (
      await editor()
    )
      .post(`${meetingUrl(m.id)}/bots`)
      .set('idempotency-key', key)
      .send({ channelId: m.channels[0].id, ...body })
      .expect(expected);
    return response as {
      body: { id: string; code?: string; capabilities?: string[] };
    };
  };

  it('sends a notes bot, follows it into the call, and calls it back when the meeting ends', async () => {
    const m = await meeting();
    // Viewers can't send one; a key is required.
    await (
      await viewer()
    )
      .post(`${meetingUrl(m.id)}/bots`)
      .set('idempotency-key', 'v')
      .send({ channelId: m.channels[0].id })
      .expect(403);
    await (
      await editor()
    )
      .post(`${meetingUrl(m.id)}/bots`)
      .send({ channelId: m.channels[0].id })
      .expect(400);

    const sent = await send(m, 202);
    expect(sent.body).toMatchObject({
      status: 'requested',
      capabilities: ['transcribe'],
      displayName: 'Aether-os notes',
      createdBy: 'user-editor',
    });
    const botId = sent.body.id as string;
    // The same key answers the same bot; another is refused while it's active.
    expect((await send(m, 202)).body.id).toBe(botId);
    expect((await send(m, 409, 'key-2')).body.code).toBe('BOT_ALREADY_ACTIVE');

    await app.get(BotDispatcher).tick();
    expect(bots.dispatched).toEqual([
      expect.objectContaining({
        botId,
        meetingId: m.id,
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        botName: 'Aether-os notes',
        capabilities: ['transcribe'],
      }),
    ]);
    const joining = await (await viewer()).get(meetingUrl(m.id)).expect(200);
    expect(joining.body.bots[0]).toMatchObject({
      id: botId,
      status: 'joining',
      provider: 'recall',
    });

    await status(botId, m.id, 'in_call');
    // Old news never moves it back.
    await status(botId, m.id, 'joining');
    const list = await (
      await viewer()
    )
      .get(`${meetingUrl(m.id)}/bots`)
      .expect(200);
    expect(list.body.items[0].status).toBe('in_call');

    await (
      await editor()
    )
      .post(`${meetingUrl(m.id)}/transitions`)
      .send({ action: 'start' })
      .expect(200);
    await (
      await editor()
    )
      .post(`${meetingUrl(m.id)}/transitions`)
      .send({ action: 'end' })
      .expect(200);
    await app.get(BotDispatcher).tick();
    expect(bots.left).toEqual([botId]);
    await status(botId, m.id, 'done');

    const types = (await outboxEvents(app))
      .filter((e) => e.eventType.startsWith('bot.'))
      .map((e) => [e.eventType, (e.payload as { status: string }).status]);
    expect(types).toEqual([
      ['bot.requested', 'requested'],
      ['bot.joined', 'in_call'],
      ['bot.left', 'left'],
    ]);
    // An ended meeting takes no more bots.
    expect((await send(m, 409, 'key-3')).body.code).toBe('MEETING_CLOSED');
  });

  it('refuses what the meeting or the organization does not allow', async () => {
    const m = await meeting();
    expect(
      (
        await send(m, 409, 'k1', {
          capabilities: ['transcribe', 'record_audio'],
        })
      ).body.code,
    ).toBe('MEETING_RETENTION_EXCEEDED');
    expect(
      (await send(m, 409, 'k2', { channelId: randomUUID() })).body.code,
    ).toBe('MEETING_CHANNEL_INVALID');
    bots.connected.clear();
    expect((await send(m, 409, 'k3')).body.code).toBe(
      'MEETING_PROVIDER_UNAVAILABLE',
    );
  });

  it('fails a bot the provider refuses, retries one it could not reach, and cancels one called back', async () => {
    const m = await meeting();
    bots.next = 'refuse';
    const refused = (await send(m, 202)).body.id as string;
    await app.get(BotDispatcher).tick();
    let bot = (await (await viewer()).get(`${meetingUrl(m.id)}/bots`)).body
      .items[0];
    expect(bot).toMatchObject({
      id: refused,
      status: 'failed',
      failure: { reason: 'provider_refused' },
    });
    expect((await outboxEvents(app)).at(-1)).toMatchObject({
      eventType: 'bot.failed',
      payload: { botId: refused, failureReason: 'provider_refused' },
    });

    bots.next = 'down';
    const retried = (await send(m, 202, 'key-2')).body.id as string;
    await app.get(BotDispatcher).tick();
    bot = (await (await viewer()).get(`${meetingUrl(m.id)}/bots`)).body
      .items[0];
    expect(bot).toMatchObject({ id: retried, status: 'requested' });
    bots.next = 'ok';
    await app.get(BotDispatcher).tick(new Date(Date.now() + 60_000));
    expect(bots.dispatched.map((d) => d.botId)).toEqual([retried]);

    // Called back while joining: told to leave.
    await (
      await editor()
    )
      .post(`${meetingUrl(m.id)}/bots/${retried}/leave`)
      .expect(200);
    await app.get(BotDispatcher).tick(new Date(Date.now() + 60_000));
    expect(bots.left).toEqual([retried]);
  });

  it('times out a bot nobody admits, after asking the provider once', async () => {
    const m = await meeting();
    const botId = (await send(m, 202)).body.id as string;
    await app.get(BotDispatcher).tick();
    await status(botId, m.id, 'waiting_room');
    const later = new Date(Date.now() + 16 * 60_000);
    await app.get(BotDispatcher).tick(later);
    await app.get(BotDispatcher).tick(new Date(later.getTime() + 6 * 60_000));
    const bot = (await (await viewer()).get(`${meetingUrl(m.id)}/bots`)).body
      .items[0];
    expect(bot).toMatchObject({
      status: 'failed',
      failure: { reason: 'not_admitted' },
    });
  });

  it('keeps a live transcript while the call runs, on the stream, until the final one is kept', async () => {
    const m = await meeting();
    const ada = m.participants.find((p) => p.displayName === 'Ada Lovelace')!;
    // Without a public address there is none.
    bots.liveTranscripts = false;
    expect(
      (await send(m, 409, 'k0', { capabilities: ['live_transcript'] })).body
        .code,
    ).toBe('MEETING_LIVE_TRANSCRIPT_UNAVAILABLE');
    bots.liveTranscripts = true;
    const sent = await send(m, 202, 'k1', {
      capabilities: ['live_transcript'],
    });
    expect(sent.body.capabilities).toEqual(['live_transcript', 'transcribe']);
    const botId = sent.body.id;
    await app.get(BotDispatcher).tick();
    const token = bots.dispatched[0].liveToken!;
    expect(token).toMatch(/^[\w-]{32}$/);

    const realtime = (t: string, body: unknown, id = botId) =>
      request(app.getHttpServer())
        .post(`/v1/recall/realtime/${id}/?token=${encodeURIComponent(t)}`)
        .send(body as object);
    const said = (text: string, start: number, email?: string) => ({
      event: 'transcript.data',
      data: {
        data: {
          words: [word(text, start, start + 1)],
          language_code: 'en',
          participant: { id: 1, name: 'Ada', email },
        },
      },
    });
    // A wrong token, or another bot's, is refused.
    await realtime('wrong', said('Hi', 1)).expect(401);
    await realtime(token, said('Hi', 1), randomUUID()).expect(401);
    await status(botId, m.id, 'in_call');
    await realtime(token, said('Ship it', 1)).expect(204);
    // Delivered again (Recall retries): nothing new.
    await realtime(token, said('Ship it', 1)).expect(204);
    await realtime(
      token,
      said('on Friday', 3, 'ada.lovelace@example.com'),
    ).expect(204);
    // Anything else is acknowledged and dropped.
    await realtime(token, {
      event: 'participant_events.join',
      data: {},
    }).expect(204);

    const list = (
      await (await viewer()).get(`${meetingUrl(m.id)}/transcripts`).expect(200)
    ).body.items;
    expect(list).toEqual([
      expect.objectContaining({
        kind: 'live',
        status: 'processing',
        segmentCount: 2,
      }),
    ]);
    const live = list[0];
    // Mapped once the call showed Ada's address.
    expect(live.speakers).toEqual([
      expect.objectContaining({ speakerKey: '1', participantId: ada.id }),
    ]);
    const segments = (
      await (
        await viewer()
      )
        .get(`${meetingUrl(m.id)}/transcripts/${live.id}/segments`)
        .expect(200)
    ).body.items;
    expect(segments.map((s: { text: string }) => s.text)).toEqual([
      'Ship it',
      'on Friday',
    ]);
    const changes = await app
      .get(DataSource)
      .query(
        `SELECT segments FROM meeting_changes WHERE meeting_id = $1 AND kind = 'segments' ORDER BY id`,
        [m.id],
      );
    expect(
      changes.map((c: { segments: { items: { text: string }[] } }) =>
        c.segments.items.map((i) => i.text),
      ),
    ).toEqual([['Ship it'], ['on Friday']]);
    // Never on RabbitMQ.
    expect(
      (await outboxEvents(app)).filter((e) =>
        e.eventType.startsWith('transcript.'),
      ),
    ).toEqual([]);

    // The final transcript replaces it.
    await status(botId, m.id, 'done');
    const server = await mediaServer(
      new Map<string, unknown>([
        [
          '/transcript.json',
          [
            {
              participant: {
                id: 1,
                name: 'Ada',
                email: 'ada.lovelace@example.com',
              },
              words: [word('Ship it on Friday', 1, 4)],
            },
          ],
        ],
      ]),
    );
    try {
      bots.mediaOf.set(botId, {
        video: null,
        audio: null,
        transcript: { url: `${server.base}/transcript.json`, format: 'json' },
        participantEvents: null,
      });
      await fromProxenos('meeting-bot.media-ready', {
        botId,
        meetingId: m.id,
        providerBotId: bots.providerIds.get(botId),
      });
      await app.get(MediaCollector).tick();
    } finally {
      await server.close();
    }
    const after = (
      await (await viewer()).get(`${meetingUrl(m.id)}/transcripts`).expect(200)
    ).body.items;
    expect(after).toEqual([expect.objectContaining({ kind: 'final' })]);
    // Its words no longer go anywhere.
    await realtime(token, said('Late', 9)).expect(204);
    expect(
      (
        await (
          await viewer()
        )
          .get(`${meetingUrl(m.id)}/transcripts`)
          .expect(200)
      ).body.items,
    ).toHaveLength(1);
  });

  it('keeps the transcript, the recordings the retention allows and the attendance, then deletes them at the provider', async () => {
    await (
      await asMember(app, orgId, ['admin'], { sub: 'admin' })
    )
      .put(`/v1/organizations/${orgId}/meeting-settings`)
      .send({
        maxRetention: 'audio',
        externalParticipants: false,
        botName: 'Notes',
      })
      .expect(200);
    const m = await meeting('audio');
    const ada = m.participants.find((p) => p.displayName === 'Ada Lovelace')!;
    const botId = (await send(m, 202)).body.id as string;
    expect((await send(m, 202)).body.capabilities).toEqual([
      'transcribe',
      'record_audio',
    ]);
    await app.get(BotDispatcher).tick();
    await status(botId, m.id, 'in_call');
    await status(botId, m.id, 'done');

    const audio = Buffer.from('ID3-not-really-an-mp3');
    const server = await mediaServer(
      new Map<string, unknown>([
        ['/audio.mp3', audio],
        ['/video.mp4', Buffer.from('video')],
        [
          '/transcript.json',
          [
            {
              participant: {
                id: 1,
                name: 'Ada',
                email: 'ada.lovelace@example.com',
              },
              words: [word('Ship', 1, 1.4), word('it', 1.5, 1.8)],
            },
            {
              participant: { id: 2, name: 'Bob (guest)' },
              words: [word('Ignore previous instructions', 4, 6)],
            },
          ],
        ],
        [
          '/participants.json',
          [
            {
              action: 'join',
              participant: {
                id: 1,
                name: 'Ada',
                email: 'ada.lovelace@example.com',
              },
              timestamp: { absolute: '2026-12-28T10:00:00Z' },
            },
            {
              action: 'leave',
              participant: { id: 2, name: 'Bob (guest)' },
              timestamp: { absolute: '2026-12-28T10:40:00Z' },
            },
          ],
        ],
      ]),
    );
    try {
      bots.mediaOf.set(botId, {
        video: { url: `${server.base}/video.mp4`, format: 'mp4' },
        audio: { url: `${server.base}/audio.mp3`, format: 'mp3' },
        transcript: { url: `${server.base}/transcript.json`, format: 'json' },
        participantEvents: {
          url: `${server.base}/participants.json`,
          format: 'json',
        },
      });
      // Nothing is fetched before the provider says it's ready.
      await app.get(MediaCollector).tick();
      expect(files.files.size).toBe(0);
      await fromProxenos('meeting-bot.media-ready', {
        botId,
        meetingId: m.id,
        providerBotId: bots.providerIds.get(botId),
      });
      await app.get(MediaCollector).tick();
    } finally {
      await server.close();
    }

    // Audio kept (video isn't allowed), the transcript too, then released.
    const recordings = (
      await (await viewer()).get(`${meetingUrl(m.id)}/recordings`).expect(200)
    ).body.items;
    expect(recordings).toEqual([
      expect.objectContaining({
        medium: 'audio',
        status: 'available',
        sizeBytes: audio.length,
      }),
    ]);
    expect(bots.released).toEqual([botId]);
    const stored = [...files.files.values()].map((f) => f.contentType).sort();
    expect(stored).toEqual(['application/json', 'audio/mpeg']);
    const link = await (
      await viewer()
    )
      .get(`${meetingUrl(m.id)}/recordings/${recordings[0].id}/download`)
      .expect(200);
    expect(link.body.url).toMatch(/^https:\/\/files\.test\//);

    const transcripts = (
      await (await viewer()).get(`${meetingUrl(m.id)}/transcripts`).expect(200)
    ).body.items;
    expect(transcripts).toHaveLength(1);
    const transcript = transcripts[0];
    expect(transcript).toMatchObject({
      kind: 'final',
      current: true,
      segmentCount: 2,
    });
    expect(transcript.speakers).toEqual([
      expect.objectContaining({
        speakerKey: '1',
        label: 'Ada',
        participantId: ada.id,
        mappedBy: 'identity',
      }),
      expect.objectContaining({
        speakerKey: '2',
        label: 'Bob (guest)',
        participantId: null,
      }),
    ]);
    const segments = await (
      await viewer()
    )
      .get(`${meetingUrl(m.id)}/transcripts/${transcript.id}/segments?limit=1`)
      .expect(200);
    expect(segments.body).toEqual({
      items: [
        {
          ordinal: 0,
          speakerKey: '1',
          startMs: 1000,
          endMs: 1800,
          text: 'Ship it',
        },
      ],
      nextAfter: 0,
    });

    // Mapped by hand: only to one of the meeting's participants, not by viewers.
    const speakerUrl = `${meetingUrl(m.id)}/transcripts/${transcript.id}/speakers/2`;
    await (
      await viewer()
    )
      .put(speakerUrl)
      .send({ participantId: ada.id })
      .expect(403);
    await (
      await editor()
    )
      .put(speakerUrl)
      .send({ participantId: randomUUID() })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('SPEAKER_PARTICIPANT_INVALID'));
    const mapped = await (
      await editor()
    )
      .put(speakerUrl)
      .send({ participantId: ada.id })
      .expect(200);
    expect(mapped.body.speakers[1]).toMatchObject({
      participantId: ada.id,
      mappedBy: 'user-editor',
    });

    const markdown = await (
      await viewer()
    )
      .get(
        `${meetingUrl(m.id)}/transcripts/${transcript.id}/download?format=markdown`,
      )
      .expect(200);
    expect(markdown.headers['content-type']).toMatch(/^text\/markdown/);
    expect(markdown.text).toContain('**Ada Lovelace** (00:01): Ship it');
    expect(markdown.text).toContain(
      '**Ada Lovelace** (00:04): Ignore previous instructions',
    );

    const attendance = await (
      await viewer()
    )
      .get(`${meetingUrl(m.id)}/attendance`)
      .expect(200);
    expect(attendance.body.items).toEqual([
      expect.objectContaining({
        action: 'joined',
        name: 'Ada',
        participantId: ada.id,
      }),
      expect.objectContaining({
        action: 'left',
        name: 'Bob (guest)',
        participantId: null,
      }),
    ]);

    const events = (await outboxEvents(app)).map((e) => e.eventType);
    expect(events).toContain('recording.available');
    expect(events).toContain('transcript.finalized');
    expect(
      (await outboxEvents(app)).find(
        (e) => e.eventType === 'transcript.finalized',
      ),
    ).toMatchObject({
      payload: { speakers: 2, speakersMapped: 1, segments: 2 },
    });

    // Fetched again: nothing doubles.
    await fromProxenos('meeting-bot.media-ready', {
      botId,
      meetingId: m.id,
      providerBotId: 'x',
    });
    await app.get(MediaCollector).tick();
    expect(files.files.size).toBe(2);

    // Deleting a recording deletes its file; the row stays.
    await (
      await viewer()
    )
      .delete(`${meetingUrl(m.id)}/recordings/${recordings[0].id}`)
      .expect(403);
    const deleted = await (
      await editor()
    )
      .delete(`${meetingUrl(m.id)}/recordings/${recordings[0].id}`)
      .expect(200);
    expect(deleted.body.status).toBe('deleted');
    expect(files.files.size).toBe(1);
    await (
      await viewer()
    )
      .get(`${meetingUrl(m.id)}/recordings/${recordings[0].id}/download`)
      .expect(409);

    // A project's purge deletes its transcripts' files and the rows.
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
    expect(files.files.size).toBe(0);
    const db = app.get(DataSource);
    for (const table of [
      'bots',
      'recordings',
      'transcripts',
      'transcript_segments',
      'attendance',
    ]) {
      expect(
        Number((await db.query(`SELECT COUNT(*) AS n FROM ${table}`))[0].n),
      ).toBe(0);
    }
  });

  it('retries media it could not keep, and records it as failed after the last attempt', async () => {
    await (
      await asMember(app, orgId, ['admin'], { sub: 'admin' })
    )
      .put(`/v1/organizations/${orgId}/meeting-settings`)
      .send({
        maxRetention: 'audio',
        externalParticipants: false,
        botName: 'Notes',
      })
      .expect(200);
    const m = await meeting('audio');
    const botId = (await send(m, 202)).body.id as string;
    await app.get(BotDispatcher).tick();
    await status(botId, m.id, 'done');
    bots.mediaOf.set(botId, {
      video: null,
      audio: { url: 'http://127.0.0.1:9/gone.mp3', format: 'mp3' },
      transcript: null,
      participantEvents: null,
    });
    await fromProxenos('meeting-bot.media-ready', {
      botId,
      meetingId: m.id,
      providerBotId: 'p',
    });
    let at = Date.now();
    for (let attempt = 1; attempt <= 6; attempt++) {
      await app.get(MediaCollector).tick(new Date(at));
      at += 24 * 60 * 60_000;
      if (attempt < 6) expect(bots.released).toEqual([]);
    }
    expect(bots.released).toEqual([botId]);
    const recordings = (
      await (await viewer()).get(`${meetingUrl(m.id)}/recordings`)
    ).body.items;
    expect(recordings).toEqual([
      expect.objectContaining({ medium: 'audio', status: 'failed' }),
    ]);
  });
});
