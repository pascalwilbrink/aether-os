import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { publishedAgent, publishedCouncil } from './agora.js';
import { createApp } from './app.js';
import type { Client } from './auth.js';
import type { ScriptedPylonModels } from './fake-models.js';
import type { FakePolis } from './fake-polis.js';
import type { FakeSessionTokens } from './fake-session-tokens.js';
import { tokens } from './tokens.js';

const ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-00000000acc1';
const OTHER_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-00000000acc2';
const THREAD = '0193a1b2-c3d4-7e5f-8a9b-00000000f001';

interface AguiEvent {
  type: string;
  [key: string]: unknown;
}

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

const eventsOf = (body: string): AguiEvent[] =>
  body
    .split('\n\n')
    .filter((frame) => frame.startsWith('data: '))
    .map((frame) => JSON.parse(frame.slice('data: '.length)) as AguiEvent);

/** Calling agents with a service account's API key (docs/agent-calls.md). */
describe('Agent calls (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let models: ScriptedPylonModels;
  let sessionTokens: FakeSessionTokens;
  let orgId: string;
  let projectId: string;
  let agentId: string;
  let versionId: string;

  beforeEach(async () => {
    ({ app, polis, models, sessionTokens } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    ({ agentId, versionId } = await publishedAgent(app, orgId, {
      instructions: 'You answer customers.',
    }));
  });

  afterEach(async () => {
    await app.close();
  });

  /** A service account's token from its API key, as Pistis issues it. */
  const account = async (
    claims: Record<string, unknown> = {},
    sub = ACCOUNT,
  ): Promise<Client> => {
    const token = await tokens.sign({
      sub,
      sub_type: 'service_account',
      org_id: orgId,
      org_roles: ['member'],
      project_roles: { [projectId]: 'editor' },
      scope: 'api',
      ...claims,
    });
    return request
      .agent(app.getHttpServer())
      .set('authorization', `Bearer ${token}`);
  };

  const path = (agent = agentId, project = projectId) =>
    `/v1/organizations/${orgId}/projects/${project}/agents/${agent}/agui`;

  let runs = 0;
  const input = (threadId: string, text: string, id = `m-${runs + 1}`) => ({
    threadId,
    runId: `run-${++runs}`,
    messages: [{ id, role: 'user', content: text }],
  });

  const call = async (client: Client, body: object, agent = agentId) =>
    eventsOf(
      (
        await client
          .post(path(agent))
          .send(body)
          .buffer(true)
          .parse(sseText)
          .expect(200)
          .expect('content-type', /text\/event-stream/)
      ).body as string,
    );

  it('opens a session on the first call by threadId and continues it after', async () => {
    const caller = await account();
    models.replies = [{ text: 'Hello, how can I help?' }];
    const first = await call(caller, input(THREAD, 'Hi'));
    expect(first[0]).toMatchObject({ type: 'RUN_STARTED', threadId: THREAD });
    expect(first.at(-1)?.type).toBe('RUN_FINISHED');

    const [session] = (await app
      .get(DataSource)
      .query(
        `SELECT id, agent_id, agent_version_id, started_by FROM sessions`,
      )) as Record<string, string>[];
    expect(session).toEqual({
      id: THREAD,
      agent_id: agentId,
      agent_version_id: versionId,
      started_by: ACCOUNT,
    });
    // The session token is the service account's own, exchanged at Pistis.
    expect(sessionTokens.requests[0]).toMatchObject({
      sessionId: THREAD,
      agentId,
      agentVersionId: versionId,
    });

    models.replies = [{ text: 'Your order shipped.' }];
    await call(caller, input(THREAD, 'Where is my order?'));
    const messages = (await app
      .get(DataSource)
      .query(
        `SELECT role FROM session_messages WHERE session_id = $1 ORDER BY ordinal`,
        [THREAD],
      )) as { role: string }[];
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    // The model saw the conversation so far.
    expect(JSON.stringify(models.calls.at(-1)?.prompt)).toContain(
      'Hello, how can I help?',
    );
  });

  it("keeps a thread to its caller and agent, and a key's agents to themselves", async () => {
    const caller = await account();
    models.replies = [{ text: 'Hi.' }];
    await call(caller, input(THREAD, 'Hi'));

    // Another service account, or another agent, can't continue it.
    const other = await account({}, OTHER_ACCOUNT);
    await other.post(path()).send(input(THREAD, 'Hello?')).expect(404);
    const { agentId: second } = await publishedAgent(app, orgId, {
      instructions: 'Another agent.',
    });
    await caller.post(path(second)).send(input(THREAD, 'Hello?')).expect(404);

    // A key naming agents reaches only those.
    const limited = await account({ agent_ids: [second] });
    await limited
      .post(path())
      .send(input('0193a1b2-c3d4-7e5f-8a9b-00000000f002', 'Hi'))
      .expect(404);
    models.replies = [{ text: 'Hi from the second.' }];
    await call(
      limited,
      input('0193a1b2-c3d4-7e5f-8a9b-00000000f003', 'Hi'),
      second,
    );

    // A threadId must be a UUID: the session.
    const bad = await caller.post(path()).send(input('thread-1', 'Hi'));
    expect(bad.status).toBe(400);
  });

  it('needs agent:invoke in the project and the caller’s own token', async () => {
    // A viewer may not call agents.
    const viewer = await account({ project_roles: { [projectId]: 'viewer' } });
    await viewer.post(path()).send(input(THREAD, 'Hi')).expect(403);
    // No role in the project: it isn't there.
    const outsider = await account({ project_roles: {} });
    await outsider.post(path()).send(input(THREAD, 'Hi')).expect(404);
    // A session's token doesn't open sessions.
    const session = await account({
      project_id: projectId,
      session_id: '0193a1b2-c3d4-7e5f-8a9b-00000000f00a',
      act: { sub: 'hephaestus', sub_type: 'service' },
    });
    await session.post(path()).send(input(THREAD, 'Hi')).expect(403);
    // Pistis refusing the session token is a 403, and nothing runs.
    sessionTokens.refuse = true;
    const caller = await account();
    await caller.post(path()).send(input(THREAD, 'Hi')).expect(403);
  });

  it('calls a council at its own endpoint, never with a key naming agents', async () => {
    const { agentId: memberId } = await publishedAgent(app, orgId, {
      instructions: 'You know the warehouse.',
    });
    const { councilId, versionId: councilVersionId } = await publishedCouncil(
      app,
      orgId,
      {
        facilitatorId: agentId,
        members: [{ agentId: memberId, participation: 'required' }],
      },
    );
    const councilPath = `/v1/organizations/${orgId}/projects/${projectId}/councils/${councilId}/agui`;
    const caller = await account();
    models.replies = [{ text: 'The council is listening.' }];
    const events = eventsOf(
      (
        await caller
          .post(councilPath)
          .send(input(THREAD, 'Should we ship today?'))
          .buffer(true)
          .parse(sseText)
          .expect(200)
      ).body as string,
    );
    expect(events.at(-1)?.type).toBe('RUN_FINISHED');
    const [session] = (await app
      .get(DataSource)
      .query(
        `SELECT council_id, council_version_id, agent_id, started_by FROM sessions`,
      )) as Record<string, string>[];
    expect(session).toEqual({
      council_id: councilId,
      council_version_id: councilVersionId,
      agent_id: agentId,
      started_by: ACCOUNT,
    });
    // The council's session isn't the facilitator's agent session.
    await caller
      .post(path())
      .send(input(THREAD, 'Hi', 'm-x'))
      .expect(404);
    // A key naming agents calls no council.
    const limited = await account({ agent_ids: [agentId, memberId] });
    await limited
      .post(councilPath)
      .send(input('0193a1b2-c3d4-7e5f-8a9b-00000000f004', 'Hi'))
      .expect(404);
    // Nor a viewer.
    const viewer = await account({ project_roles: { [projectId]: 'viewer' } });
    await viewer
      .post(councilPath)
      .send(input('0193a1b2-c3d4-7e5f-8a9b-00000000f005', 'Hi'))
      .expect(403);
  });
});
