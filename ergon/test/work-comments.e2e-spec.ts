import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { v7 as uuidv7 } from 'uuid';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';
import { tokens } from './tokens.js';

describe('Work comments (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner'], { sub: 'owner-1' });
  });

  afterEach(async () => {
    await app.close();
  });

  const items = () => `/v1/organizations/${orgId}/work-items`;

  const createItem = async () =>
    (
      await owner
        .post(items())
        .send({ type: 'task', title: 'Write the report', projectId })
        .expect(201)
    ).body as { id: string };

  const comments = (workItemId: string) => `${items()}/${workItemId}/comments`;

  /** A project editor, who may comment but not moderate. */
  const editor = (sub: string) =>
    asMember(app, orgId, ['member'], {
      sub,
      projectRoles: { [projectId]: 'editor' },
    });

  it('keeps a discussion with edits and their earlier texts', async () => {
    const item = await createItem();
    const created = await owner
      .post(comments(item.id))
      .send({ body: 'First draft is up.' })
      .expect(201);
    expect(created.headers.etag).toBe('"1"');
    expect(created.body).toMatchObject({
      workItemId: item.id,
      body: 'First draft is up.',
      author: { sub: 'owner-1', subType: 'user' },
      version: 1,
      editedAt: null,
      deletedAt: null,
      deletedBy: null,
    });
    const id = created.body.id as string;

    // A stale version is refused, the current one edits it.
    await owner
      .put(`${comments(item.id)}/${id}`)
      .set('if-match', '"2"')
      .send({ body: 'Never' })
      .expect(412);
    const edited = await owner
      .put(`${comments(item.id)}/${id}`)
      .set('if-match', '"1"')
      .send({ body: 'Second draft is up.' })
      .expect(200);
    expect(edited.body).toMatchObject({
      body: 'Second draft is up.',
      version: 2,
    });
    expect(edited.body.editedAt).not.toBeNull();

    const revisions = await owner
      .get(`${comments(item.id)}/${id}/revisions`)
      .expect(200);
    expect(revisions.body.items).toMatchObject([
      { version: 1, body: 'First draft is up.' },
    ]);

    await owner.post(comments(item.id)).send({ body: 'And more.' }).expect(201);
    const page = await owner.get(comments(item.id)).expect(200);
    expect(page.body.items.map((c: { body: string }) => c.body)).toEqual([
      'Second draft is up.',
      'And more.',
    ]);

    const activity = await owner
      .get(`${items()}/${item.id}/activity`)
      .expect(200);
    expect(
      activity.body.items
        .filter((a: { kind: string }) => a.kind.startsWith('comment_'))
        .map((a: { kind: string; details: object }) => [a.kind, a.details]),
    ).toEqual([
      ['comment_added', { commentId: id }],
      ['comment_edited', { commentId: id }],
      ['comment_added', { commentId: expect.any(String) }],
    ]);

    const events = (await outboxEvents(app)).filter((e) =>
      e.eventType.startsWith('work-comment.'),
    );
    expect(events.slice(0, 2)).toMatchObject([
      {
        eventType: 'work-comment.created',
        aggregateId: id,
        aggregateVersion: 1,
        projectId,
        payload: {
          commentId: id,
          workItemId: item.id,
          workItemTitle: 'Write the report',
          authorSub: 'owner-1',
        },
      },
      { eventType: 'work-comment.updated', aggregateVersion: 2 },
    ]);
    // Never the text.
    expect(JSON.stringify(events)).not.toContain('draft is up');
  });

  it('lets only the author edit, and the author or an owner delete', async () => {
    const item = await createItem();
    const alice = await editor('alice');
    const bob = await editor('bob');
    const comment = (
      await alice.post(comments(item.id)).send({ body: 'Mine' }).expect(201)
    ).body as { id: string };
    const url = `${comments(item.id)}/${comment.id}`;

    await bob.put(url).send({ body: 'Not mine' }).expect(403);
    await owner.put(url).send({ body: 'Not mine either' }).expect(403);
    await bob.delete(url).expect(403);

    await alice.put(url).send({ body: 'Mine, edited' }).expect(200);
    // The owner moderates: text and revisions are erased, a tombstone stays.
    await owner.delete(url).set('if-match', '"2"').expect(204);
    const tombstone = await owner.get(url).expect(200);
    expect(tombstone.body).toMatchObject({
      body: null,
      version: 3,
      author: { sub: 'alice' },
      deletedBy: { sub: 'owner-1' },
    });
    expect(tombstone.body.deletedAt).not.toBeNull();
    await owner
      .get(`${url}/revisions`)
      .expect(200)
      .expect(({ body }) => expect(body.items).toEqual([]));

    const refused = await alice.put(url).send({ body: 'Back' }).expect(409);
    expect(refused.body.code).toBe('COMMENT_DELETED');
    await alice.delete(url).expect(409);

    // The author deletes their own.
    const second = (
      await bob.post(comments(item.id)).send({ body: 'Oops' }).expect(201)
    ).body as { id: string };
    await bob.delete(`${comments(item.id)}/${second.id}`).expect(204);
  });

  it('takes comments from agents, with their version', async () => {
    const item = await createItem();
    const agentId = uuidv7();
    const agentVersionId = uuidv7();
    const taskId = uuidv7();
    const token = await tokens.sign({
      sub: 'svc-reporter',
      sub_type: 'service_account',
      org_id: orgId,
      org_roles: ['member'],
      project_roles: { [projectId]: 'editor' },
      project_id: projectId,
      agent_id: agentId,
      agent_version_id: agentVersionId,
      task_id: taskId,
      scope: 'api',
    });
    const agent = request
      .agent(app.getHttpServer())
      .set('authorization', `Bearer ${token}`);
    const comment = await agent
      .post(comments(item.id))
      .send({ body: 'I need the Q3 numbers.' })
      .expect(201);
    expect(comment.body.author).toEqual({
      sub: 'svc-reporter',
      subType: 'service_account',
      agentId,
      agentVersionId,
      taskId,
    });
  });

  it('needs write access to comment and read access to read', async () => {
    const item = await createItem();
    const viewer = await asMember(app, orgId, ['member'], {
      sub: 'viewer',
      projectRoles: { [projectId]: 'viewer' },
    });
    const outsider = await asMember(app, orgId, ['member'], { sub: 'out' });
    await owner.post(comments(item.id)).send({ body: 'Hello' }).expect(201);

    await viewer.post(comments(item.id)).send({ body: 'Hi' }).expect(403);
    await viewer.get(comments(item.id)).expect(200);
    await outsider.get(comments(item.id)).expect(404);
    await owner.post(comments(item.id)).send({ body: '' }).expect(400);
    await owner.get(`${comments(item.id)}/${uuidv7()}`).expect(404);
  });
});
