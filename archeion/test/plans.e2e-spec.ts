import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import {
  agentTemplate,
  automationTemplate,
  kitWithAutomation,
  kitWithFiles,
  kitWithSetup,
  resourceTemplate,
} from '../libs/packages/src/testing/packages.js';
import { asMember, createApp, type Client } from './app.js';
import type { FakePackageStore } from './fake-package-store.js';
import { outboxEvents } from './outbox.js';

describe('Provisioning plans (e2e)', () => {
  let app: INestApplication<App>;
  let store: FakePackageStore;
  let organizationId: string;
  let admin: Client;
  let member: Client;
  let viewer: Client;

  const base = () => `/v1/organizations/${organizationId}`;

  beforeEach(async () => {
    ({ app, store } = await createApp());
    organizationId = uuidv7();
    admin = await asMember(app, organizationId, ['admin']);
    member = await asMember(app, organizationId, ['member']);
    viewer = await asMember(app, organizationId, ['viewer']);
  });

  afterEach(async () => {
    await app.close();
  });

  const version = async (
    kind: 'templates' | 'starter-kits',
    name: string,
    files: { path: string; content: string; encoding?: string }[],
    type?: 'files' | 'resource',
    publish = true,
  ) => {
    const item = (
      await member
        .post(`${base()}/${kind}`)
        .send(kind === 'templates' ? { name, type } : { name })
        .expect(201)
    ).body as { id: string };
    const created = (
      await member
        .post(`${base()}/${kind}/${item.id}/versions`)
        .send({ files })
        .expect(201)
    ).body as { id: string };
    if (publish) {
      await admin
        .post(`${base()}/${kind}/${item.id}/versions/${created.id}/publish`)
        .expect(200);
    }
    return { itemId: item.id, versionId: created.id };
  };

  const plan = (client: Client, body: object, key = uuidv7()) =>
    client
      .post(`${base()}/provisioning-plans`)
      .set('Idempotency-Key', key)
      .send(body);

  it('puts a kit’s automation in the plan’s project, after its agent', async () => {
    await version('templates', 'builder-agent', agentTemplate(), 'resource');
    await version(
      'templates',
      'builder-work',
      automationTemplate(),
      'resource',
    );
    await version('starter-kits', 'team', kitWithAutomation());

    const made = await plan(member, {
      source: { ref: 'starter-kit:team@^1' },
      parameters: { name: 'Docs' },
      project: { name: 'Docs', slug: 'docs' },
    }).expect(201);
    expect(
      (made.body.steps as { key: string }[]).map((step) => step.key),
    ).toEqual(['project', 'builder', 'work']);
    expect(made.body.steps[2]).toEqual({
      key: 'work',
      origin: 'work',
      service: 'kairos',
      type: 'automation',
      request: {
        name: 'Work for the Docs builder',
        trigger: {
          type: 'ergon.work-assigned',
          agentId: '$ref:steps.builder.id',
        },
        action: {},
      },
      dependsOn: ['project', 'builder'],
      projectId: '$ref:steps.project.id',
    });

    // Without a project the automation has nowhere to go.
    const refused = await plan(member, {
      source: { ref: 'starter-kit:team@^1' },
      parameters: { name: 'Docs' },
    }).expect(409);
    expect(refused.body.code).toBe('PLAN_INVALID');
    expect(refused.body.problems).toEqual([
      expect.objectContaining({ path: 'projectId' }),
    ]);
  });

  it('makes a plan: a new project, the kit’s agent, and the setup task scaffolding the kit', async () => {
    await version('templates', 'builder-agent', agentTemplate(), 'resource');
    const kit = await version('starter-kits', 'site', kitWithSetup());

    const key = uuidv7();
    const made = await plan(
      viewer,
      {
        source: { ref: 'starter-kit:site@^1' },
        parameters: { name: 'Docs' },
        project: { name: 'Docs site', slug: 'docs-site' },
      },
      key,
    ).expect(201);
    expect(made.headers.location).toBe(
      `/v1/organizations/${organizationId}/provisioning-plans/${made.body.id}`,
    );
    expect(made.body).toMatchObject({
      organizationId,
      projectId: null,
      source: {
        kind: 'starter-kit',
        name: 'site',
        displayName: 'A site',
        versionId: kit.versionId,
        version: '1.0.0',
      },
      parameters: { name: 'Docs' },
      files: [
        {
          path: 'index.md',
          origin: '',
          sizeBytes: 7,
          conflicts: expect.any(String),
        },
      ],
    });
    expect(
      (made.body.composition as { key: string }[]).map((node) => node.key),
    ).toEqual(['', 'builder']);
    expect(made.body.steps).toEqual([
      {
        key: 'project',
        origin: '',
        service: 'polis',
        type: 'project',
        request: { name: 'Docs site', slug: 'docs-site', description: '' },
        dependsOn: [],
        projectId: null,
      },
      {
        key: 'builder',
        origin: 'builder',
        service: 'agora',
        type: 'agent',
        request: {
          name: 'Docs builder',
          description: 'Sets up Docs.',
          version: expect.objectContaining({
            instructions: 'Build on the scaffold.',
          }),
        },
        dependsOn: [],
        projectId: null,
      },
      {
        key: 'setup',
        origin: '',
        service: 'hephaestus',
        type: 'task',
        request: {
          title: 'Set up Docs',
          description: 'Install and build Docs with the default theme.',
          agentId: '$ref:steps.builder.id',
          scaffold: {
            templateVersionId: kit.versionId,
            parameters: { name: 'Docs' },
            inputsSha256: made.body.inputsSha256,
          },
        },
        dependsOn: ['project', 'builder'],
        projectId: '$ref:steps.project.id',
      },
    ]);

    // The same key: the same plan.
    const again = await plan(
      viewer,
      { source: { ref: 'starter-kit:site@^1' }, parameters: { name: 'X' } },
      key,
    ).expect(200);
    expect(again.body.id).toBe(made.body.id);

    // Read back, and listed (the caller's own with createdBy=me).
    const read = await viewer
      .get(`${base()}/provisioning-plans/${made.body.id}`)
      .expect(200);
    expect(read.body).toEqual(made.body);
    const mine = await viewer
      .get(`${base()}/provisioning-plans?createdBy=me`)
      .expect(200);
    expect(
      (mine.body.items as { id: string }[]).map((item) => item.id),
    ).toEqual([made.body.id]);

    const events = (await outboxEvents(app)).filter(
      (event) => event.eventType === 'provisioning-plan.created',
    );
    expect(events).toEqual([
      expect.objectContaining({
        aggregateId: made.body.id,
        aggregateVersion: 1,
        projectId: null,
        payload: {
          planId: made.body.id,
          sourceKind: 'starter-kit',
          sourceName: 'site',
          sourceVersionId: kit.versionId,
          sourceVersion: '1.0.0',
          steps: 3,
          files: 1,
          inputsSha256: made.body.inputsSha256,
          createdBy: expect.any(String),
        },
      }),
    ]);
  });

  it('uses an existing project and a chosen agent, and makes resources only without files', async () => {
    const slides = await version('starter-kits', 'slides', kitWithFiles());
    const projectId = uuidv7();
    const agentId = uuidv7();
    const made = await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
      projectId,
      setupAgentId: agentId,
    }).expect(201);
    expect(made.body.projectId).toBe(projectId);
    expect(made.body.steps).toEqual([
      expect.objectContaining({
        key: 'setup',
        projectId,
        dependsOn: [],
        request: expect.objectContaining({
          title: 'Set up slides',
          agentId,
        }),
      }),
    ]);

    const project = await version(
      'templates',
      'project',
      resourceTemplate(),
      'resource',
    );
    const resources = await plan(member, {
      source: { versionId: project.versionId },
      parameters: { name: 'Web' },
    }).expect(201);
    expect(
      (resources.body.steps as { key: string }[]).map((step) => step.key),
    ).toEqual(['project']);
    expect(resources.body.files).toEqual([]);
  });

  it('refuses a setup agent asked for twice, or one that isn’t an agent', async () => {
    const slides = await version('starter-kits', 'slides', kitWithFiles());
    await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
      projectId: uuidv7(),
      setupAgentId: uuidv7(),
      setupAgent: { source: { ref: 'template:agent@^1' } },
    }).expect(400);
    const project = await version(
      'templates',
      'project',
      resourceTemplate(),
      'resource',
    );
    const refused = await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
      projectId: uuidv7(),
      setupAgent: {
        source: { versionId: project.versionId },
        parameters: { name: 'Web' },
      },
    }).expect(409);
    expect(refused.body.code).toBe('PLAN_INVALID');
    expect(refused.body.problems[0].path).toBe('setupAgent.source');
  });

  it('refuses plans it can’t make, with every problem', async () => {
    const slides = await version('starter-kits', 'slides', kitWithFiles());
    // Loculus down: the package can't be read (before it's cached).
    store.down = true;
    await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
      projectId: uuidv7(),
      setupAgentId: uuidv7(),
    }).expect(503);
    store.down = false;

    const refused = await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
    }).expect(409);
    expect(refused.body.code).toBe('PLAN_INVALID');
    expect(
      (refused.body.problems as { path: string }[]).map((p) => p.path),
    ).toEqual(['projectId', 'setupAgentId']);

    // A draft's files can't be scaffolded by a task.
    const draft = await version(
      'starter-kits',
      'deck',
      kitWithFiles('deck'),
      undefined,
      false,
    );
    const drafted = await plan(member, {
      source: { versionId: draft.versionId },
      parameters: { name: 'Q3' },
      projectId: uuidv7(),
      setupAgentId: uuidv7(),
    }).expect(409);
    expect(drafted.body.problems).toEqual([
      expect.objectContaining({ path: 'source' }),
    ]);

    // Parameters the kit's schema refuses.
    const invalid = await plan(member, {
      source: { versionId: slides.versionId },
      parameters: {},
      projectId: uuidv7(),
      setupAgentId: uuidv7(),
    }).expect(409);
    expect(invalid.body.code).toBe('PARAMETERS_INVALID');

    // An existing project and a new one.
    await plan(member, {
      source: { versionId: slides.versionId },
      parameters: { name: 'Q3' },
      projectId: uuidv7(),
      project: { name: 'A', slug: 'a' },
    }).expect(400);

    // No Idempotency-Key.
    await member
      .post(`${base()}/provisioning-plans`)
      .send({ source: { versionId: slides.versionId } })
      .expect(400);

    // Another organization's plan.
    await member.get(`${base()}/provisioning-plans/${uuidv7()}`).expect(404);

    expect(
      (await outboxEvents(app)).filter(
        (event) => event.eventType === 'provisioning-plan.created',
      ),
    ).toEqual([]);
  });
});
