import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { publishedAgent } from './agora.js';
import { createApp } from './app.js';
import { asMember, type Client } from './auth.js';
import type { ScriptedPylonModels } from './fake-models.js';
import type { FakePolis } from './fake-polis.js';
import { tokens } from './tokens.js';

const sseText = (
  response: request.Response,
  callback: (error: Error | null, body: string) => void,
) => {
  const stream = response as unknown as NodeJS.ReadableStream;
  let body = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => (body += chunk));
  stream.on('end', () => callback(null, body));
};

describe('Meeting sessions (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let models: ScriptedPylonModels;
  let orgId: string;
  let projectId: string;
  let agentId: string;
  let ada: Client;
  let grace: Client;
  let alan: Client;
  let synaxis: string;
  let base: string;
  const meetingId = '0190f5a0-0000-7000-8000-00000000a001';

  beforeEach(async () => {
    ({ app, polis, models } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    ({ agentId } = await publishedAgent(app, orgId, {
      instructions: 'You take part in meetings.',
    }));
    ada = await asMember(app, orgId, ['member'], { [projectId]: 'viewer' });
    grace = await asMember(
      app,
      orgId,
      ['member'],
      { [projectId]: 'viewer' },
      'user-2',
    );
    alan = await asMember(
      app,
      orgId,
      ['member'],
      { [projectId]: 'viewer' },
      'user-3',
    );
    synaxis = await tokens.service('synaxis', [
      'platform:read',
      'platform:manage',
    ]);
    base = `/v1/organizations/${orgId}/meeting-sessions`;
  });

  afterEach(async () => {
    await app.close();
  });

  const asSynaxis = () =>
    request
      .agent(app.getHttpServer())
      .set('authorization', `Bearer ${synaxis}`);

  const sessionPath = (sessionId: string) =>
    `/v1/organizations/${orgId}/projects/${projectId}/sessions/${sessionId}`;

  const open = (overrides: Record<string, unknown> = {}) =>
    asSynaxis()
      .post(base)
      .send({
        projectId,
        meetingId,
        agentId,
        startedBy: 'user-1',
        people: [
          { userId: 'user-1', name: 'Ada' },
          { userId: 'user-2', name: 'Grace' },
        ],
        title: 'Release planning',
        brief: 'Purpose: decide what goes into the release.',
        ...overrides,
      });

  const run = (
    client: Client,
    sessionId: string,
    id: string,
    content: string,
  ) =>
    client
      .post(`${sessionPath(sessionId)}/runs`)
      .send({
        threadId: sessionId,
        runId: `run-${id}`,
        messages: [{ id, role: 'user', content }],
      })
      .buffer(true)
      .parse(sseText);

  const published = async (eventType: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message->'payload' AS payload FROM outbox WHERE routing_key = $1 ORDER BY created_at`,
          [eventType],
        )) as { payload: Record<string, unknown> }[]
    ).map((row) => row.payload);

  it('opens one session per meeting, used by its people, with the brief and their names', async () => {
    const opened = await open().expect(201);
    expect(opened.body).toMatchObject({
      meetingId,
      startedBy: 'user-1',
      people: [
        { userId: 'user-1', name: 'Ada' },
        { userId: 'user-2', name: 'Grace' },
      ],
      status: 'active',
    });
    const sessionId = opened.body.id as string;
    // Again for the same meeting: the first.
    const again = await open({ title: 'Other' }).expect(200);
    expect(again.body.id).toBe(sessionId);
    expect(
      (await published('session.started')).map((event) => event.meetingId),
    ).toEqual([meetingId]);

    // Grace, one of its people, runs it; the agent sees the brief and her name.
    models.replies = [{ text: 'Noted, Grace.' }];
    await run(grace, sessionId, 'm-1', 'Can we ship the search?').expect(200);
    const prompt = JSON.stringify(models.calls.at(-1)?.prompt);
    expect(prompt).toContain('decide what goes into the release');
    expect(prompt).toContain('[Grace:]');
    // Alan isn't one of them: a 404, as for anyone else's session.
    await alan.get(sessionPath(sessionId)).expect(404);

    // Synaxis adds Alan.
    await asSynaxis()
      .put(`${base}/${sessionId}/people`)
      .send({
        people: [
          { userId: 'user-1', name: 'Ada' },
          { userId: 'user-2', name: 'Grace' },
          { userId: 'user-3', name: 'Alan' },
        ],
      })
      .expect(200);
    models.replies = [{ text: 'Hello Alan.' }];
    await run(alan, sessionId, 'm-2', 'Hi all').expect(200);
    await ada.get(sessionPath(sessionId)).expect(200);

    // Its messages, for the transcript, with who wrote them.
    const messages = await asSynaxis()
      .get(`${base}/${sessionId}/messages`)
      .expect(200);
    const items = messages.body.items as {
      role: string;
      author: { userId: string | null };
      content: string;
    }[];
    expect(
      items.map((message) => [
        message.role,
        message.author.userId,
        message.content,
      ]),
    ).toEqual([
      ['user', 'user-2', 'Can we ship the search?'],
      ['assistant', null, 'Noted, Grace.'],
      ['user', 'user-3', 'Hi all'],
      ['assistant', null, 'Hello Alan.'],
    ]);

    // The meeting ends: so does the session.
    const ended = await asSynaxis()
      .post(`${base}/${sessionId}/end`)
      .expect(200);
    expect(ended.body).toMatchObject({
      status: 'ended',
      endedReason: 'closed',
    });
    expect(await published('session.ended')).toEqual([
      expect.objectContaining({ meetingId, reason: 'closed' }),
    ]);
    await asSynaxis()
      .put(`${base}/${sessionId}/people`)
      .send({ people: [] })
      .expect(409);
  });

  it('is for platform services, and only for meetings’ sessions', async () => {
    await ada.post(base).send({}).expect(403);
    const own = await ada
      .post(`/v1/organizations/${orgId}/projects/${projectId}/sessions`)
      .send({ agentId })
      .expect(201);
    await asSynaxis().get(`${base}/${own.body.id}/messages`).expect(404);
    await asSynaxis().post(`${base}/${own.body.id}/end`).expect(404);
    const reader = await tokens.service('reader', ['platform:read']);
    await request(app.getHttpServer())
      .post(base)
      .set('authorization', `Bearer ${reader}`)
      .send({
        projectId,
        meetingId,
        agentId,
        startedBy: 'user-1',
        people: [],
        brief: 'x',
      })
      .expect(403);
  });
});
