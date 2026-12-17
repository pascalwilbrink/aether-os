import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const AGENT_VERSION = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';

describe('Work artifacts (e2e)', () => {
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
  const artifacts = (id: string) => `${items()}/${id}/artifacts`;

  const createItem = async (title = 'Ship the release') =>
    (
      await owner
        .post(items())
        .send({ type: 'task', title, projectId })
        .expect(201)
    ).body as { id: string };

  const list = async (id: string) =>
    (await owner.get(artifacts(id)).expect(200)).body.items as {
      id: string;
      role: string;
      linkedBy: unknown;
      artifact: Record<string, unknown>;
    }[];

  /** An event from Hephaestus or Proxenos, through Ergon's inbox. */
  const deliver = (
    source: 'hephaestus' | 'proxenos',
    eventType: string,
    aggregateId: string,
    aggregateVersion: number,
    payload: Record<string, unknown>,
  ) =>
    app.get(EventInbox).receive(source, {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId,
      aggregateVersion,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload,
    } as DomainEvent);

  it('links artifacts by where they live, once per organization', async () => {
    const first = await createItem('First');
    const second = await createItem('Second');
    const fileId = uuidv7();

    const linked = await owner
      .post(artifacts(first.id))
      .send({ role: 'input', kind: 'file', fileId, title: 'Brief.pdf' })
      .expect(201);
    expect(linked.body).toMatchObject({
      workItemId: first.id,
      role: 'input',
      linkedBy: { sub: 'owner-1' },
      artifact: {
        kind: 'file',
        title: 'Brief.pdf',
        fileId,
        repository: null,
        state: null,
        createdBy: { sub: 'owner-1' },
      },
    });

    // The same file, from another work item: the same artifact.
    const again = await owner
      .post(artifacts(second.id))
      .send({ role: 'reference', kind: 'file', fileId })
      .expect(201);
    expect(again.body.artifact.id).toBe(linked.body.artifact.id);
    expect(again.body.artifact.title).toBe('Brief.pdf');

    const pr = await owner
      .post(artifacts(first.id))
      .send({
        role: 'deliverable',
        kind: 'pull_request',
        repository: 'Acme/App',
        number: 12,
      })
      .expect(201);
    expect(pr.body.artifact).toMatchObject({
      title: 'Acme/App#12',
      url: 'https://github.com/Acme/App/pull/12',
    });

    const duplicate = await owner
      .post(artifacts(first.id))
      .send({ role: 'input', kind: 'file', fileId })
      .expect(409);
    expect(duplicate.body.code).toBe('ARTIFACT_ALREADY_LINKED');

    expect((await list(first.id)).map((link) => link.role)).toEqual([
      'input',
      'deliverable',
    ]);

    const activity = await owner
      .get(`${items()}/${first.id}/activity`)
      .expect(200);
    expect(
      activity.body.items
        .filter((a: { kind: string }) => a.kind === 'artifact_linked')
        .map((a: { details: { title: string; role: string } }) => [
          a.details.role,
          a.details.title,
        ]),
    ).toEqual([
      ['input', 'Brief.pdf'],
      ['deliverable', 'Acme/App#12'],
    ]);

    // Unlinking the last link forgets the artifact; the other link keeps it.
    await owner.delete(`${artifacts(first.id)}/${linked.body.id}`).expect(204);
    expect((await list(second.id))[0].artifact.id).toBe(
      linked.body.artifact.id,
    );
    await owner.delete(`${artifacts(second.id)}/${again.body.id}`).expect(204);
    const relinked = await owner
      .post(artifacts(second.id))
      .send({ role: 'input', kind: 'file', fileId })
      .expect(201);
    expect(relinked.body.artifact.id).not.toBe(linked.body.artifact.id);

    const events = (await outboxEvents(app)).filter((e) =>
      e.eventType.startsWith('work-artifact.'),
    );
    expect(events.map((e) => [e.eventType, e.aggregateVersion])).toEqual([
      ['work-artifact.linked', 1],
      ['work-artifact.linked', 1],
      ['work-artifact.linked', 1],
      ['work-artifact.unlinked', 2],
      ['work-artifact.unlinked', 2],
      ['work-artifact.linked', 1],
    ]);
  });

  it('checks the reference each kind needs', async () => {
    const item = await createItem();
    const refused = await owner
      .post(artifacts(item.id))
      .send({
        role: 'input',
        kind: 'pull_request',
        number: 3,
        fileId: uuidv7(),
      })
      .expect(400);
    expect(
      refused.body.errors.map((e: { pointer: string }) => e.pointer).sort(),
    ).toEqual(['/fileId', '/repository']);
    await owner
      .post(artifacts(item.id))
      .send({ role: 'input', kind: 'link', url: 'http://plain.example.com' })
      .expect(400);
    await owner
      .post(artifacts(item.id))
      .send({ role: 'input', kind: 'link', url: 'https://docs.example.com/x' })
      .expect(201)
      .expect(({ body }) =>
        expect(body.artifact.title).toBe('docs.example.com'),
      );
  });

  it('needs write access to link and read access to list', async () => {
    const item = await createItem();
    const viewer = await asMember(app, orgId, ['member'], {
      sub: 'viewer',
      projectRoles: { [projectId]: 'viewer' },
    });
    await viewer
      .post(artifacts(item.id))
      .send({ role: 'input', kind: 'link', url: 'https://example.com' })
      .expect(403);
    await viewer.get(artifacts(item.id)).expect(200);
    await owner.delete(`${artifacts(item.id)}/${uuidv7()}`).expect(404);
  });

  it("links a task's primary artifacts as outputs and follows their status", async () => {
    const item = await createItem();
    const taskId = uuidv7();
    await deliver('hephaestus', 'task.created', taskId, 1, {
      taskId,
      parentTaskId: null,
      topLevelTaskId: taskId,
      agentId: AGENT,
      agentVersionId: AGENT_VERSION,
      serviceAccountId: uuidv7(),
      requestedBy: 'kairos',
      idempotencyKey: uuidv7(),
      status: 'queued',
      taskTemplateId: null,
      taskTemplateVersion: null,
      workContext: {
        workItemId: item.id,
        organizationId: orgId,
        agentId: AGENT,
        departmentId: null,
        teamId: null,
      },
    });
    const primary = uuidv7();
    const artifactCreated = (artifactId: string, isPrimary: boolean) =>
      deliver('hephaestus', 'artifact.created', artifactId, 1, {
        artifactId,
        taskId,
        executionId: uuidv7(),
        kind: 'pull_request',
        status: 'draft',
        primary: isPrimary,
      });
    await artifactCreated(uuidv7(), false);
    await artifactCreated(primary, true);
    // Another task's artifact belongs to no work.
    await deliver('hephaestus', 'artifact.created', uuidv7(), 1, {
      artifactId: uuidv7(),
      taskId: uuidv7(),
      executionId: uuidv7(),
      kind: 'text',
      status: 'final',
      primary: true,
    });

    let links = await list(item.id);
    expect(links).toMatchObject([
      {
        role: 'output',
        linkedBy: null,
        artifact: {
          kind: 'task_artifact',
          title: 'Pull request',
          taskId,
          artifactId: primary,
          state: 'draft',
          createdBy: null,
        },
      },
    ]);

    const statusChanged = (version: number, from: string, to: string) =>
      deliver('hephaestus', 'artifact.status-changed', primary, version, {
        artifactId: primary,
        taskId,
        from,
        to,
        revisionOf: null,
      });
    await statusChanged(3, 'draft', 'final');
    // An older event arriving late changes nothing.
    await statusChanged(2, 'draft', 'changes_requested');
    links = await list(item.id);
    expect(links[0].artifact.state).toBe('final');
  });

  it("keeps a linked pull request's state from Proxenos", async () => {
    const item = await createItem();
    await owner
      .post(artifacts(item.id))
      .send({
        role: 'deliverable',
        kind: 'pull_request',
        repository: 'acme/app',
        number: 7,
      })
      .expect(201);
    const pullRequest = (version: number, state: string) =>
      deliver('proxenos', 'git.pull-request.updated', uuidv7(), version, {
        repositoryId: uuidv7(),
        repository: 'Acme/App',
        projectIds: [projectId],
        links: [],
        number: 7,
        url: 'https://github.com/Acme/App/pull/7',
        state,
        branch: 'feature',
        baseBranch: 'main',
        headSha: 'abc',
        mergedAt: state === 'merged' ? new Date().toISOString() : null,
        fromAetherOs: false,
      });
    await pullRequest(2, 'merged');
    await pullRequest(1, 'open');
    const [link] = await list(item.id);
    expect(link.artifact).toMatchObject({
      state: 'merged',
      url: 'https://github.com/Acme/App/pull/7',
    });
  });
});
