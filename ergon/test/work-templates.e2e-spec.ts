import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

describe('Work templates (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  const PERSON = uuidv7();
  const AGENT = uuidv7();

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    await deliver('polis', 'person.created', PERSON, {
      personId: PERSON,
      userId: null,
      departmentIds: [],
    });
    await deliver('agora', 'agent.created', AGENT, {
      agentId: AGENT,
      name: 'Coder',
      description: '',
      createdBy: 'owner-1',
      createdAt: new Date().toISOString(),
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const deliver = (
    source: string,
    eventType: string,
    aggregateId: string,
    payload: unknown,
  ) =>
    app.get(EventInbox).receive(source, {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload,
    } as DomainEvent);

  const items = () => `/v1/organizations/${orgId}/work-items`;
  const templates = () => `/v1/organizations/${orgId}/work-templates`;

  const incident = {
    type: 'incident',
    title: 'Incident',
    description: 'Something is down.',
    priority: 'urgent',
    needsReview: true,
    requirements: [{ key: 'REQ-1', description: 'Service restored' }],
    responsible: { kind: 'person', id: PERSON },
    parts: [
      {
        type: 'research',
        title: 'Find the cause',
        responsible: { kind: 'agent', id: AGENT },
      },
      { type: 'task', title: 'Write the postmortem' },
    ],
  };

  const createTemplate = async (body: Record<string, unknown> = {}) =>
    (
      await owner
        .post(templates())
        .send({ name: 'Incident', content: incident, ...body })
        .expect(201)
    ).body as { id: string; version: number };

  it('makes the work it describes, with its parts and who is responsible', async () => {
    const template = await createTemplate();
    const made = await owner
      .post(`${templates()}/${template.id}/work-items`)
      .send({ projectId, title: 'Sign-in is down', status: 'todo' })
      .expect(201);
    expect(made.headers.location).toBe(`${items()}/${made.body.id}`);
    expect(made.body).toMatchObject({
      projectId,
      type: 'incident',
      title: 'Sign-in is down',
      description: 'Something is down.',
      priority: 'urgent',
      needsReview: true,
      status: 'todo',
      requirements: [{ key: 'REQ-1', description: 'Service restored' }],
      responsible: { kind: 'person', id: PERSON },
      templateId: template.id,
      templateVersion: 1,
    });

    const parts = (
      await owner
        .get(items())
        .query({ projectId, parentId: made.body.id })
        .expect(200)
    ).body.items as Record<string, unknown>[];
    expect(
      parts
        .map((part) => ({
          title: part.title,
          status: part.status,
          responsible: part.responsible,
          templateId: part.templateId,
        }))
        .sort((a, b) => String(a.title).localeCompare(String(b.title))),
    ).toEqual([
      {
        title: 'Find the cause',
        status: 'todo',
        responsible: { kind: 'agent', id: AGENT, versionId: null },
        templateId: template.id,
      },
      {
        title: 'Write the postmortem',
        status: 'todo',
        responsible: null,
        templateId: template.id,
      },
    ]);
    // The agent made responsible is announced as any assignment is (Kairos
    // starts it).
    const changes = (await outboxEvents(app)).filter(
      (event) => event.eventType === 'work-assignment.changed',
    );
    expect(changes).toHaveLength(2);
  });

  it('keeps a project template to its project, and all or nothing', async () => {
    const template = await createTemplate({ projectId, name: 'Ours' });
    // Without projectId: its project.
    const made = await owner
      .post(`${templates()}/${template.id}/work-items`)
      .send({})
      .expect(201);
    expect(made.body.projectId).toBe(projectId);
    await owner
      .post(`${templates()}/${template.id}/work-items`)
      .send({ projectId: polis.project(orgId) })
      .expect(400)
      .expect((res) => expect(res.body.errors[0].pointer).toBe('/projectId'));

    // The agent archived since: nothing is made.
    await app.get(EventInbox).receive('agora', {
      eventId: uuidv7(),
      eventType: 'agent.archived',
      schemaVersion: 1,
      aggregateId: AGENT,
      aggregateVersion: 2,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload: { agentId: AGENT },
    } as DomainEvent);
    const before = (await owner.get(items()).query({ projectId }).expect(200))
      .body.items.length;
    await owner
      .post(`${templates()}/${template.id}/work-items`)
      .send({})
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('AGENT_ARCHIVED'));
    expect(
      (await owner.get(items()).query({ projectId }).expect(200)).body.items,
    ).toHaveLength(before);
  });

  it('is changed, listed and archived', async () => {
    const template = await createTemplate();
    const ours = await createTemplate({ projectId, name: 'Bug' });
    await owner
      .post(templates())
      .send({ name: 'Incident', content: incident })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('WORK_TEMPLATE_EXISTS'));

    const changed = await owner
      .put(`${templates()}/${template.id}`)
      .set('if-match', '1')
      .send({
        name: 'Incident',
        content: { type: 'incident', title: 'Incident', parts: [] },
      })
      .expect(200);
    expect(changed.body.version).toBe(2);
    await owner
      .put(`${templates()}/${template.id}`)
      .set('if-match', '1')
      .send({ name: 'Incident', content: incident })
      .expect(412);

    const names = async (query: Record<string, string> = {}) =>
      (await owner.get(templates()).query(query).expect(200)).body.items.map(
        (t: { name: string }) => t.name,
      );
    expect(await names()).toEqual(['Incident']);
    expect(await names({ projectId })).toEqual(['Bug', 'Incident']);

    const archived = await owner
      .post(`${templates()}/${ours.id}/archive`)
      .expect(200);
    expect(archived.body).toMatchObject({ status: 'archived', version: 2 });
    await owner.post(`${templates()}/${ours.id}/archive`).expect(200);
    expect(await names({ projectId })).toEqual(['Incident']);
    expect(await names({ projectId, status: 'archived' })).toEqual(['Bug']);
    await owner
      .post(`${templates()}/${ours.id}/work-items`)
      .send({})
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('WORK_TEMPLATE_ARCHIVED'));

    expect(
      (await outboxEvents(app))
        .filter((event) => event.eventType.startsWith('work-template.'))
        .map((event) => event.eventType),
    ).toEqual([
      'work-template.created',
      'work-template.created',
      'work-template.updated',
      'work-template.archived',
    ]);
  });

  it('checks who is responsible, and the permissions of its scope', async () => {
    await owner
      .post(templates())
      .send({
        name: 'X',
        content: {
          type: 'task',
          title: 'X',
          parts: [
            {
              type: 'task',
              title: 'Y',
              responsible: { kind: 'person', id: uuidv7() },
            },
          ],
        },
      })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('UNKNOWN_ASSIGNEE'));

    const orgTemplate = await createTemplate();
    const ours = await createTemplate({ projectId, name: 'Ours' });
    const editor = await asMember(app, orgId, ['member'], {
      sub: 'editor-1',
      projectRoles: { [projectId]: 'editor' },
    });
    // Members read the organization's templates and use them in their project.
    await editor.get(`${templates()}/${orgTemplate.id}`).expect(200);
    await editor
      .post(`${templates()}/${orgTemplate.id}/work-items`)
      .send({ projectId })
      .expect(201);
    await editor
      .put(`${templates()}/${ours.id}`)
      .send({ name: 'Ours', content: { type: 'task', title: 'T' } })
      .expect(200);
    // Viewers read them, and change nothing.
    const viewer = await asMember(app, orgId, ['viewer'], {
      sub: 'viewer-1',
      projectRoles: { [projectId]: 'viewer' },
    });
    await viewer.get(`${templates()}/${orgTemplate.id}`).expect(200);
    await viewer
      .put(`${templates()}/${orgTemplate.id}`)
      .send({ name: 'Incident', content: incident })
      .expect(403);
    await viewer
      .post(`${templates()}/${orgTemplate.id}/work-items`)
      .send({ projectId })
      .expect(403);
    const outsider = await asMember(app, orgId, ['member'], {
      sub: 'outsider-1',
    });
    await outsider.get(`${templates()}/${ours.id}`).expect(404);
  });
});
