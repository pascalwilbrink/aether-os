import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import { createApp } from './app.js';
import { asMember, type Client } from './auth.js';
import type { FakeScaffoldPins } from './fake-archeion.js';
import type { FakePolis } from './fake-polis.js';
import { publishedAgent } from './agora.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const FEATURE = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';
const versionBody = (sandboxRequired: boolean) => ({
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude', temperature: 0.2 },
  capabilities: ['code'],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired,
  },
});

/** Pinning tasks' scaffolds (docs/archeion.md, Scaffolds on tasks). */
describe('Scaffolds on tasks (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let scaffolds: FakeScaffoldPins;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let agentId: string;
  let chatAgentId: string;
  let tasks: string;
  let key = 0;

  beforeEach(async () => {
    ({ app, polis, scaffolds } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    tasks = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;
    agentId = (await publishedAgent(app, orgId, versionBody(true))).agentId;
    chatAgentId = (await publishedAgent(app, orgId, versionBody(false)))
      .agentId;
    scaffolds.add(FEATURE, {
      kind: 'template',
      name: 'laravel-feature',
      version: '1.2.0',
      defaults: { tests: true },
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const create = (extra: Record<string, unknown>, idempotencyKey?: string) =>
    owner
      .post(tasks)
      .set('idempotency-key', idempotencyKey ?? `key-${++key}`)
      .send({
        title: 'Invoices',
        description: 'Implement invoices.',
        agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        ...extra,
      });

  it('pins the exact version and its parameters, once per idempotency key', async () => {
    const created = await create(
      {
        scaffold: {
          templateVersionId: FEATURE,
          parameters: { name: 'Invoice' },
          path: 'app',
        },
      },
      'pin-once',
    ).expect(201);
    expect(created.body.scaffold).toEqual({
      templateVersionId: FEATURE,
      kind: 'template',
      name: 'laravel-feature',
      version: '1.2.0',
      parameters: { tests: true, name: 'Invoice' },
      path: 'app',
      inputsSha256: 'a'.repeat(64),
    });
    const read = await owner.get(`${tasks}/${created.body.id}`).expect(200);
    expect(read.body.scaffold).toEqual(created.body.scaffold);

    // The same key: the same task, not pinned again.
    await create(
      { scaffold: { templateVersionId: FEATURE } },
      'pin-once',
    ).expect(200);
    expect(scaffolds.requests).toHaveLength(1);

    // Without one: null.
    const plain = await create({}).expect(201);
    expect(plain.body.scaffold).toBeNull();
  });

  it("refuses what can't be scaffolded", async () => {
    const unknown = await create({
      scaffold: { templateVersionId: '0193a1b2-c3d4-7e5f-8a9b-0000000000f9' },
    }).expect(409);
    expect(unknown.body.code).toBe('TASK_SCAFFOLD_INVALID');

    // Its agent version must have a sandbox to write it into.
    const noSandbox = await create({
      agentId: chatAgentId,
      scaffold: { templateVersionId: FEATURE },
    }).expect(409);
    expect(noSandbox.body.code).toBe('TASK_SCAFFOLD_INVALID');

    // Only on a top-level task.
    const parent = await create({}).expect(201);
    const subtask = await create({
      parentTaskId: parent.body.id,
      scaffold: { templateVersionId: FEATURE },
    }).expect(409);
    expect(subtask.body.code).toBe('TASK_SCAFFOLD_INVALID');
  });

  it("fills a template's inputs into its scaffold, and inherits it", async () => {
    const templates = `/v1/organizations/${orgId}/task-templates`;
    const organization = await owner
      .post(templates)
      .send({
        name: 'A Laravel feature',
        title: 'Implement {{feature}}',
        instructions: 'Implement {{feature}} in the scaffolded files.',
        agentId,
        inputs: [{ name: 'feature', description: 'Its model, singular' }],
        scaffold: {
          templateVersionId: FEATURE,
          parameters: { name: '{{feature}}', label: 'The {{feature}} feature' },
          path: 'features/{{feature}}',
        },
      })
      .expect(201);
    const version = await owner
      .get(`${templates}/${organization.body.id}/versions/1`)
      .expect(200);
    expect(version.body.effective.scaffold).toMatchObject({
      templateVersionId: FEATURE,
    });

    const task = await owner
      .post(
        `/v1/organizations/${orgId}/projects/${projectId}/task-templates/${organization.body.id}/tasks`,
      )
      .set('idempotency-key', `key-${++key}`)
      .send({
        serviceAccountId: SERVICE_ACCOUNT,
        inputs: { feature: 'Invoice' },
      })
      .expect(201);
    expect(task.body.scaffold).toMatchObject({
      parameters: {
        tests: true,
        name: 'Invoice',
        label: 'The Invoice feature',
      },
      path: 'features/Invoice',
    });

    // Placeholders must name inputs.
    const undeclared = await owner
      .post(templates)
      .send({
        name: 'Broken',
        title: 'Implement it',
        instructions: 'Implement it.',
        agentId,
        scaffold: {
          templateVersionId: FEATURE,
          parameters: { name: '{{missing}}' },
        },
      })
      .expect(409);
    expect(undeclared.body.code).toBe('TASK_TEMPLATE_INVALID');

    // A project template inherits it and can't name another.
    const project = await owner
      .post(templates)
      .send({
        name: 'Ours',
        projectId,
        extends: { templateId: organization.body.id, version: 1 },
        scaffold: { templateVersionId: FEATURE },
      })
      .expect(409);
    expect(project.body.code).toBe('TASK_TEMPLATE_INVALID');
    const inheriting = await owner
      .post(templates)
      .send({
        name: 'Ours',
        projectId,
        extends: { templateId: organization.body.id, version: 1 },
      })
      .expect(201);
    const effective = await owner
      .get(`${templates}/${inheriting.body.id}/versions/1`)
      .expect(200);
    expect(effective.body.effective.scaffold?.templateVersionId).toBe(FEATURE);
  });
});
