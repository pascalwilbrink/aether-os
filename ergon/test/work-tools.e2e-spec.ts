import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { tokens } from './tokens.js';

describe("Ergon's tools for agents (e2e)", () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
  });

  afterEach(async () => {
    await app.close();
  });

  /** An agent's task token, an editor in the project. */
  const agentToken = (role = 'editor') =>
    tokens.sign({
      sub: 'svc-coder',
      sub_type: 'service_account',
      org_id: orgId,
      org_roles: ['member'],
      project_roles: { [projectId]: role },
      project_id: projectId,
      agent_id: uuidv7(),
      agent_version_id: uuidv7(),
      task_id: uuidv7(),
      scope: 'api',
    });

  let nextId = 1;
  /** One JSON-RPC request to the stateless MCP endpoint. */
  const rpc = async (
    token: string,
    method: string,
    params: Record<string, unknown> = {},
  ) =>
    request(app.getHttpServer())
      .post('/v1/mcp')
      .set('authorization', `Bearer ${token}`)
      .set('accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: nextId++, method, params });

  const call = async (
    token: string,
    name: string,
    args: Record<string, unknown>,
  ) => {
    const response = await rpc(token, 'tools/call', { name, arguments: args });
    expect(response.status).toBe(200);
    const result = response.body.result as {
      isError?: boolean;
      content: { text: string }[];
    };
    const text = result.content[0].text;
    return result.isError
      ? { error: text }
      : { value: JSON.parse(text) as Record<string, unknown> };
  };

  it('lists its tools', async () => {
    const token = await agentToken();
    const init = await rpc(token, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('ergon');

    const list = await rpc(token, 'tools/list');
    expect(
      (list.body.result.tools as { name: string }[]).map((t) => t.name).sort(),
    ).toEqual([
      'add_comment',
      'create_work_item',
      'get_work_item',
      'link_artifact',
      'list_comments',
      'list_work_items',
      'request_handoff',
      'transition_work_item',
    ]);
  });

  it('works on work as the agent, with the API rules', async () => {
    const token = await agentToken();
    const parent = (
      await owner
        .post(`/v1/organizations/${orgId}/work-items`)
        .send({ type: 'feature', title: 'Search', projectId })
        .expect(201)
    ).body as { id: string };

    const child = await call(token, 'create_work_item', {
      type: 'task',
      title: 'Index the documents',
      projectId,
      parentId: parent.id,
    });
    expect(child.value).toMatchObject({
      title: 'Index the documents',
      parentId: parent.id,
      status: 'backlog',
      createdBy: { sub: 'svc-coder', subType: 'service_account' },
    });
    const childId = child.value!.id as string;

    expect(
      (await call(token, 'list_work_items', { parentId: parent.id })).value,
    ).toMatchObject({ items: [{ id: childId }] });

    expect(
      (
        await call(token, 'transition_work_item', {
          workItemId: childId,
          action: 'plan',
        })
      ).value,
    ).toMatchObject({ status: 'todo' });
    // A transition the status doesn't allow is the tool's error.
    expect(
      (
        await call(token, 'transition_work_item', {
          workItemId: childId,
          action: 'approve',
        })
      ).error,
    ).toMatch(/^INVALID_TRANSITION: /);

    await call(token, 'add_comment', {
      workItemId: childId,
      body: 'Started on it.',
    });
    expect(
      (await call(token, 'list_comments', { workItemId: childId })).value,
    ).toMatchObject({ items: [{ body: 'Started on it.' }] });

    expect(
      (
        await call(token, 'link_artifact', {
          workItemId: childId,
          role: 'output',
          kind: 'link',
          url: 'https://example.com/report',
        })
      ).value,
    ).toMatchObject({ role: 'output', artifact: { kind: 'link' } });
    expect(
      (
        await call(token, 'link_artifact', {
          workItemId: childId,
          role: 'output',
          kind: 'link',
        })
      ).error,
    ).toMatch(/^VALIDATION_FAILED: /);

    expect(
      (await call(token, 'get_work_item', { workItemId: childId })).value,
    ).toMatchObject({ id: childId, status: 'todo' });
    // Another organization's work, or none, is not found.
    expect(
      (await call(token, 'get_work_item', { workItemId: uuidv7() })).error,
    ).toMatch(/^404: /);
  });

  it("refuses what the agent's role doesn't allow, and needs a token", async () => {
    const viewer = await agentToken('viewer');
    expect(
      (
        await call(viewer, 'create_work_item', {
          type: 'task',
          title: 'Nope',
          projectId,
        })
      ).error,
    ).toMatch(/^403: /);
    await request(app.getHttpServer())
      .post('/v1/mcp')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
    await request(app.getHttpServer())
      .get('/v1/mcp')
      .set('authorization', `Bearer ${viewer}`)
      .expect(405);
  });
});
