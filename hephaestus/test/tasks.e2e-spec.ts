import { randomUUID } from 'node:crypto';

import {
  ServiceUnavailableException,
  type INestApplication,
} from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { TasksService } from '@hephaestus/tasks';

import { createApp, MISSING_ID } from './app.js';
import { asMember, type Client } from './auth.js';
import { tokens } from './tokens.js';
import type { FakeTaskContextSource } from './fake-knowledge.js';
import type { FakeEvaluatorPins } from './fake-kriterion.js';
import type { FakePylon } from './fake-models.js';
import {
  organizationEvent,
  projectArchived,
  type FakePolis,
} from './fake-polis.js';
import {
  archiveAgent,
  createAgent,
  publishedAgent,
  publishVersion,
} from './agora.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const versionBody = {
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude', temperature: 0.2 },
  capabilities: ['chat'],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
};

describe('Tasks (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let pylon: FakePylon;
  let knowledge: FakeTaskContextSource;
  let evaluators: FakeEvaluatorPins;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let agentId: string;
  let versionId: string;
  let base: string;
  let key = 0;

  beforeEach(async () => {
    ({ app, polis, pylon, knowledge, evaluators } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    base = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;

    const published = await publishedAgent(app, orgId, versionBody);
    agentId = published.agentId;
    versionId = published.versionId;
  });

  afterEach(async () => {
    await app.close();
  });

  const body = (extra: Record<string, unknown> = {}) => ({
    title: 'Fix the login bug',
    instructions: "Users can't sign in with uppercase emails.",
    agentId,
    serviceAccountId: SERVICE_ACCOUNT,
    ...extra,
  });

  const create = (
    client: Client,
    extra: Record<string, unknown> = {},
    idempotencyKey = `key-${++key}`,
  ) =>
    client.post(base).set('idempotency-key', idempotencyKey).send(body(extra));

  it("sets a tree's budget in Pylon with the caller's own token", async () => {
    const created = await create(owner, { budgetUsd: '2' }).expect(201);
    const tree = pylon.treeBudgets.get(created.body.id);
    // The request's own token (a JWT), not Hephaestus's.
    expect(tree).toEqual({
      limitUsd: '2',
      token: expect.stringMatching(/^eyJ/),
      version: 1,
    });

    // Read and raised through any task of the tree.
    const subtask = await create(owner, { parentTaskId: created.body.id });
    await owner
      .get(`${base}/${subtask.body.id}/budget`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          scope: 'task_tree',
          scopeId: created.body.id,
          limitUsd: '2.000000',
        }),
      );
    // Pylon checks If-Match against the budget's version.
    await owner
      .put(`${base}/${subtask.body.id}/budget`)
      .set('If-Match', '"0"')
      .send({ limitUsd: '5' })
      .expect(412);
    const raised = await owner
      .put(`${base}/${subtask.body.id}/budget`)
      .set('If-Match', '"1"')
      .send({ limitUsd: '5' })
      .expect(200);
    expect(raised.headers.etag).toBe('"2"');
    expect(pylon.treeBudgets.get(created.body.id)?.limitUsd).toBe('5');

    // Only on a top-level task.
    const refused = await create(owner, {
      parentTaskId: created.body.id,
      budgetUsd: '1',
    }).expect(409);
    expect(refused.body.code).toBe('TASK_BUDGET_INVALID');
  });

  it('creates a task with the agent version pinned, once per idempotency key', async () => {
    const first = await create(owner, {}, 'issue-42').expect(201);
    expect(first.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/),
      organizationId: orgId,
      projectId,
      parentTaskId: null,
      origin: null,
      plan: null,
      planFailure: null,
      workContext: null,
      evidence: null,
      topLevelTaskId: first.body.id,
      title: 'Fix the login bug',
      description: "Users can't sign in with uppercase emails.",
      instructions: "Users can't sign in with uppercase emails.",
      requirements: [],
      expectedOutcome: null,
      constraints: [],
      deliverables: [],
      agentId,
      agentVersionId: versionId,
      serviceAccountId: SERVICE_ACCOUNT,
      requestedBy: 'user-1',
      status: 'queued',
      failureReason: null,
      pausedFor: null,
      dependsOn: [],
      attempt: 1,
      primaryArtifactId: null,
      review: { artifactKinds: [], agent: null },
      reviewRound: 0,
      scaffold: null,
      acceptanceCriteria: [],
      taskTemplateId: null,
      taskTemplateVersion: null,
      repository: null,
      concurrency: null,
      concurrencyLimit: null,
      inputFiles: [],
      inputArtifacts: [],
      spec: null,
      onBehalfOf: null,
      context: [],
      untrustedInputs: [],
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      finishedAt: null,
      version: 1,
    });

    // The same key: the same task, not a second one.
    const again = await create(
      owner,
      { title: 'Something else' },
      'issue-42',
    ).expect(200);
    expect(again.body.id).toBe(first.body.id);
    const list = await owner.get(base).expect(200);
    expect(list.body.items).toHaveLength(1);

    await owner.get(`${base}/${first.body.id}`).expect(200);
    await owner.get(`${base}/${MISSING_ID}`).expect(404);
  });

  it('keeps the files a task starts from, each once', async () => {
    const fileId = '0195f2a0-0000-7000-8000-0000000000f1';
    const created = await create(
      owner,
      { inputFiles: [{ fileId }, { fileId }] },
      'with-files',
    ).expect(201);
    expect(created.body.inputFiles).toEqual([{ fileId }]);
    expect(
      (await owner.get(`${base}/${created.body.id}`).expect(200)).body
        .inputFiles,
    ).toEqual([{ fileId }]);
    await create(
      owner,
      { inputFiles: Array.from({ length: 21 }, () => ({ fileId })) },
      'too-many-files',
    ).expect(400);
  });

  it("keeps a task's brief, and the criteria its deliverables imply", async () => {
    const created = await create(
      owner,
      {
        instructions: undefined,
        description: 'Customers need invoices.',
        requirements: [
          { key: 'REQ-1', description: 'Expose GET /v1/invoices' },
        ],
        expectedOutcome: 'Invoices can be listed.',
        constraints: [{ key: 'CON-1', description: 'No new dependencies' }],
        deliverables: [
          {
            key: 'notes',
            kind: 'file',
            description: 'Release notes',
            path: 'notes-*.md',
            primary: true,
          },
        ],
        acceptanceCriteria: [
          {
            key: 'listed',
            description: 'Invoices are listed',
            requirementKey: 'REQ-1',
            check: { type: 'manual' },
          },
        ],
      },
      'with-brief',
    ).expect(201);
    expect(created.body).toMatchObject({
      description: 'Customers need invoices.',
      instructions: 'Customers need invoices.',
      requirements: [{ key: 'REQ-1', description: 'Expose GET /v1/invoices' }],
      expectedOutcome: 'Invoices can be listed.',
      constraints: [{ key: 'CON-1', description: 'No new dependencies' }],
      deliverables: [{ key: 'notes', kind: 'file', path: 'notes-*.md' }],
      acceptanceCriteria: [
        { key: 'listed', requirementKey: 'REQ-1', source: 'task' },
        {
          key: 'deliverable.notes',
          description: 'Deliverable notes: Release notes',
          check: { type: 'artifact', deliverable: 'notes' },
          source: 'deliverable',
        },
      ],
    });
  });

  it('fills text from outside in where people read the task', async () => {
    const input = {
      name: 'issue.title',
      source: 'GitHub issue #12 in acme/api, opened by @octocat',
      value: 'Login fails',
    };
    const created = await create(
      owner,
      {
        title: 'Fix {{issue.title}}',
        instructions: undefined,
        description: 'The issue: {{issue.title}}. Keep {{other}} as it is.',
        requirements: [
          { key: 'REQ-1', description: 'No more {{issue.title}}' },
        ],
        untrustedInputs: [input],
      },
      'with-untrusted',
    ).expect(201);
    expect(created.body).toMatchObject({
      title: 'Fix Login fails',
      description: 'The issue: Login fails. Keep {{other}} as it is.',
      requirements: [{ key: 'REQ-1', description: 'No more Login fails' }],
      untrustedInputs: [input],
    });
    const twice = await create(owner, {
      untrustedInputs: [input, input],
    }).expect(409);
    expect(twice.body.code).toBe('TASK_FIELDS_INVALID');
  });

  it("gives a platform service a task's brief as given, and what else it needed", async () => {
    const created = await create(owner, {
      title: 'Fix {{issue.title}}',
      requirements: [{ key: 'REQ-1', description: 'Emails ignore case' }],
      acceptanceCriteria: [
        {
          key: 'tests',
          description: 'The tests pass',
          check: { type: 'manual' },
        },
      ],
      untrustedInputs: [
        { name: 'issue.title', source: 'GitHub issue #3', value: 'Login' },
      ],
    }).expect(201);
    const path = `/v1/organizations/${orgId}/tasks/${created.body.id}/brief`;
    const kriterion = await tokens.service('kriterion', ['platform:read']);

    const brief = await request(app.getHttpServer())
      .get(path)
      .set('authorization', `Bearer ${kriterion}`)
      .expect(200);
    expect(brief.body).toEqual({
      taskId: created.body.id,
      organizationId: orgId,
      projectId,
      parentTaskId: null,
      status: 'queued',
      agentId,
      taskTemplateId: null,
      title: 'Fix {{issue.title}}',
      description: "Users can't sign in with uppercase emails.",
      expectedOutcome: null,
      requirements: [{ key: 'REQ-1', description: 'Emails ignore case' }],
      constraints: [],
      deliverables: [],
      acceptanceCriteria: [
        {
          key: 'tests',
          description: 'The tests pass',
          check: { type: 'manual' },
          source: 'task',
        },
      ],
      replay: { repository: null, inputFiles: [] },
      needs: ['untrusted_inputs'],
    });
    await owner.get(path).expect(403);
    const other = polis.organization();
    await request(app.getHttpServer())
      .get(`/v1/organizations/${other}/tasks/${created.body.id}/brief`)
      .set('authorization', `Bearer ${kriterion}`)
      .expect(404);
  });

  it('gives what a replay needs: the commit its first checkout started from and its input files', async () => {
    const linkId = randomUUID();
    const fileId = randomUUID();
    const created = await create(owner, {
      repository: { linkId },
      inputFiles: [{ fileId }],
    }).expect(201);
    const path = `/v1/organizations/${orgId}/tasks/${created.body.id}/brief`;
    const kriterion = await tokens.service('kriterion', ['platform:read']);
    const read = () =>
      request(app.getHttpServer())
        .get(path)
        .set('authorization', `Bearer ${kriterion}`)
        .expect(200);

    // Before it ran, nothing says where it started.
    expect((await read()).body).toMatchObject({
      replay: { repository: null, inputFiles: [{ fileId }] },
      needs: ['repository'],
    });

    const sha = 'a'.repeat(40);
    await app.get(TasksService).recordStartCommit(created.body.id, sha);
    await app
      .get(TasksService)
      .recordStartCommit(created.body.id, 'b'.repeat(40));
    expect((await read()).body).toMatchObject({
      replay: {
        repository: { linkId, baseCommit: sha },
        inputFiles: [{ fileId }],
      },
      needs: [],
    });

    // The replay: a task from that commit, its subtasks at it too.
    const replay = await create(owner, {
      repository: { linkId, baseCommit: sha },
    }).expect(201);
    expect(replay.body.repository).toEqual({ linkId, baseCommit: sha });
    const subtask = await create(owner, {
      parentTaskId: replay.body.id,
    }).expect(201);
    expect(subtask.body.repository).toEqual({ linkId, baseCommit: sha });
    const own = await create(owner, {
      parentTaskId: replay.body.id,
      repository: { linkId, baseCommit: sha },
    }).expect(409);
    expect(own.body.code).toBe('TASK_FIELDS_INVALID');
    const elsewhere = await create(owner, {
      parentTaskId: replay.body.id,
      repository: { linkId: randomUUID() },
    }).expect(409);
    expect(elsewhere.body.code).toBe('TASK_FIELDS_INVALID');
  });

  /** A text artifact of a task of the project, as a spec-writing task leaves one. */
  const textArtifact = async (
    content: string,
    status = 'final',
    project = projectId,
  ): Promise<string> => {
    const task = await create(owner, {}).expect(201);
    const id = randomUUID();
    await app.get(DataSource).query(
      `INSERT INTO artifacts (id, organization_id, project_id, task_id, execution_id, agent_version_id,
         kind, status, "primary", title, metadata, body, approval_required_by, created_at, updated_at, version)
       VALUES ($1, $2, $3, $4, $5, $6, 'text', $7, true, 'Sign-in spec', '{}', $8, '[]', now(), now(), 1)`,
      [
        id,
        orgId,
        project,
        task.body.id,
        randomUUID(),
        versionId,
        status,
        JSON.stringify({ format: 'markdown', content }),
      ],
    );
    return id;
  };

  it("adds a spec's requirements and criteria to the task", async () => {
    const artifactId = await textArtifact(
      [
        '# Sign-in',
        '## REQ-1: Sign in with a passkey',
        'Without a password.',
        '- REQ-1.1: Signing in works.',
        '- REQ-1.2: The tests pass: `$ pnpm test`',
        '## REQ-2: Recovery codes',
      ].join('\n'),
    );
    const created = await create(owner, {
      spec: { artifactId },
      requirements: [{ key: 'login', description: 'Keep the login page' }],
    }).expect(201);
    expect(created.body.spec).toEqual({
      artifactId,
      title: 'Sign-in spec',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      requirementKeys: ['REQ-1', 'REQ-2'],
      criterionKeys: ['REQ-1.1', 'REQ-1.2'],
    });
    expect(created.body.requirements).toEqual([
      { key: 'login', description: 'Keep the login page' },
      {
        key: 'REQ-1',
        description: 'Sign in with a passkey\n\nWithout a password.',
      },
      { key: 'REQ-2', description: 'Recovery codes' },
    ]);
    expect(created.body.acceptanceCriteria).toEqual([
      {
        key: 'REQ-1.1',
        description: 'Signing in works.',
        requirementKey: 'REQ-1',
        check: { type: 'manual' },
        source: 'spec',
      },
      {
        key: 'REQ-1.2',
        description: 'The tests pass: `$ pnpm test`',
        requirementKey: 'REQ-1',
        check: { type: 'command', command: 'pnpm test' },
        source: 'spec',
      },
    ]);
  });

  it("refuses a spec that isn't one", async () => {
    const refused = async (artifactId: string, detail: string) => {
      const response = await create(owner, { spec: { artifactId } }).expect(
        409,
      );
      expect(response.body).toMatchObject({ code: 'TASK_SPEC_INVALID' });
      expect(response.body.detail).toContain(detail);
    };
    await refused(await textArtifact('Just notes.'), 'has no requirements');
    await refused(
      await textArtifact('## REQ-1: A draft', 'draft'),
      'is draft, not final',
    );
    await refused(
      await textArtifact('## REQ-1: Elsewhere', 'final', polis.project(orgId)),
      "isn't an artifact of the task's project",
    );
    await refused(randomUUID(), "isn't an artifact of the task's project");
    // Its keys are the task's: one the request uses too is a brief that doesn't hold.
    const clash = await create(owner, {
      spec: { artifactId: await textArtifact('## REQ-1: One') },
      requirements: [{ key: 'REQ-1', description: 'Mine' }],
    }).expect(409);
    expect(clash.body.code).toBe('TASK_FIELDS_INVALID');
  });

  it("refuses a brief that doesn't hold together", async () => {
    const refusals: [Record<string, unknown>, string][] = [
      [{ instructions: undefined }, 'TASK_FIELDS_INVALID'],
      [
        {
          requirements: [{ key: 'A', description: 'a' }],
          constraints: [{ key: 'A', description: 'b' }],
        },
        'TASK_FIELDS_INVALID',
      ],
      [
        {
          deliverables: [
            { key: 'pr', kind: 'pull_request', description: 'The fix' },
          ],
        },
        'TASK_FIELDS_INVALID',
      ],
      [
        {
          acceptanceCriteria: [
            {
              key: 'c',
              description: 'C',
              requirementKey: 'REQ-9',
              check: { type: 'manual' },
            },
          ],
        },
        'TASK_CRITERIA_INVALID',
      ],
      [
        {
          deliverables: [{ key: 'a', kind: 'text', description: 'A' }],
          acceptanceCriteria: [
            {
              key: 'deliverable.a',
              description: 'Clashes',
              check: { type: 'manual' },
            },
          ],
        },
        'TASK_CRITERIA_INVALID',
      ],
    ];
    for (const [extra, code] of refusals) {
      const res = await create(owner, extra).expect(409);
      expect(res.body.code).toBe(code);
    }
    await create(owner, {
      deliverables: [{ key: 'a', kind: 'image', description: 'Later' }],
    }).expect(400);
  });

  it('pins accepted knowledge at its current version, once each', async () => {
    const decision = knowledge.add({
      id: '0195f2a0-0000-7000-8000-0000000000c1',
      title: 'Use Postgres',
      body: 'One database engine.',
      version: 3,
    });
    const doc = knowledge.add({
      id: '0195f2a0-0000-7000-8000-0000000000c2',
      title: 'Billing runbook',
      type: 'document',
    });
    const created = await create(
      owner,
      {
        context: [
          { kind: 'knowledge', itemId: decision },
          { kind: 'knowledge', itemId: doc },
          { kind: 'knowledge', itemId: decision },
        ],
      },
      'with-context',
    ).expect(201);
    const pinned = [
      {
        kind: 'knowledge',
        itemId: decision,
        version: 3,
        type: 'decision',
        title: 'Use Postgres',
      },
      {
        kind: 'knowledge',
        itemId: doc,
        version: 1,
        type: 'document',
        title: 'Billing runbook',
      },
    ];
    expect(created.body.context).toEqual(pinned);

    // A newer version since doesn't change what the task got.
    knowledge.add({
      id: decision,
      title: 'Use Postgres and Redis',
      version: 4,
    });
    expect(
      (await owner.get(`${base}/${created.body.id}`).expect(200)).body.context,
    ).toEqual(pinned);
    // Asked again with the same key: the same task, Seshat not asked again.
    const calls = knowledge.calls.length;
    await create(
      owner,
      { context: [{ kind: 'knowledge', itemId: decision }] },
      'with-context',
    ).expect(200);
    expect(knowledge.calls).toHaveLength(calls);
  });

  it("refuses knowledge it can't pin, and waits for Seshat", async () => {
    const proposal = knowledge.add({
      id: '0195f2a0-0000-7000-8000-0000000000c3',
      title: 'Maybe use Redis',
      status: 'proposed',
    });
    for (const itemId of [proposal, MISSING_ID]) {
      const res = await create(owner, {
        context: [{ kind: 'knowledge', itemId }],
      }).expect(409);
      expect(res.body.code).toBe('TASK_CONTEXT_INVALID');
    }
    await create(owner, {
      context: [{ kind: 'file', itemId: proposal }],
    }).expect(400);
    knowledge.down = true;
    await create(owner, {
      context: [{ kind: 'knowledge', itemId: proposal }],
    }).expect(503);
    // Nothing was created.
    expect((await owner.get(base).expect(200)).body.items).toEqual([]);
  });

  it("pins the evaluator version of every judge criterion, and refuses one it can't", async () => {
    const evaluatorId = '0195f2a0-0000-7000-8000-0000000000e1';
    const published = '0195f2a0-0000-7000-8000-0000000000e2';
    const deprecated = '0195f2a0-0000-7000-8000-0000000000e3';
    evaluators.add(evaluatorId, published, {
      versions: new Map([[deprecated, true]]),
    });
    const judge = (key: string, check: Record<string, unknown> = {}) => ({
      key,
      description: 'The fix is explained',
      check: { type: 'judge', evaluatorId, ...check },
    });
    const created = await create(owner, {
      acceptanceCriteria: [
        judge('explained', { threshold: 0.8 }),
        judge('explained-before', { evaluatorVersionId: deprecated }),
      ],
    }).expect(201);
    expect(created.body.acceptanceCriteria).toEqual([
      {
        ...judge('explained', { threshold: 0.8 }),
        check: {
          type: 'judge',
          evaluatorId,
          evaluatorVersionId: published,
          threshold: 0.8,
        },
        source: 'task',
      },
      {
        ...judge('explained-before', { evaluatorVersionId: deprecated }),
        source: 'task',
      },
    ]);
    // A new published version later doesn't change the task's.
    evaluators.add(evaluatorId, MISSING_ID);
    const task = await owner.get(`${base}/${created.body.id}`).expect(200);
    expect(task.body.acceptanceCriteria[0].check.evaluatorVersionId).toBe(
      published,
    );

    for (const check of [
      { evaluatorId: MISSING_ID },
      { evaluatorVersionId: '0195f2a0-0000-7000-8000-0000000000e9' },
      { threshold: 1.5 },
    ]) {
      const res = await create(owner, {
        acceptanceCriteria: [judge('explained', check)],
      });
      expect([400, 409]).toContain(res.status);
      if (res.status === 409)
        expect(res.body.code).toBe('TASK_CRITERIA_INVALID');
    }
    evaluators.unavailable = new ServiceUnavailableException('down');
    await create(owner, { acceptanceCriteria: [judge('explained')] }).expect(
      503,
    );
    expect((await owner.get(base).expect(200)).body.items).toHaveLength(1);
  });

  it('needs an idempotency key, a published agent and an active project', async () => {
    const missing = await owner.post(base).send(body()).expect(400);
    expect(missing.body.errors).toEqual([
      expect.objectContaining({
        parameter: 'Idempotency-Key',
        code: 'REQUIRED',
      }),
    ]);

    const draftOnly = await createAgent(app, orgId, { name: 'Draft' });
    const unpublished = await create(owner, { agentId: draftOnly }).expect(409);
    expect(unpublished.body.code).toBe('AGENT_NOT_PUBLISHED');
    const retired = await publishedAgent(app, orgId);
    await archiveAgent(app, orgId, retired.agentId, 3);
    const archivedAgent = await create(owner, {
      agentId: retired.agentId,
    }).expect(409);
    expect(archivedAgent.body.code).toBe('AGENT_ARCHIVED');
    await create(owner, { agentId: MISSING_ID }).expect(404);

    await projectArchived(app, orgId, projectId, 2);
    const archived = await create(owner).expect(409);
    expect(archived.body.code).toBe('PROJECT_ARCHIVED');
  });

  it('pins a version it names, published or deprecated, instead of the published one', async () => {
    const { agentId, versionId: first } = await publishedAgent(app, orgId);
    const second = await publishVersion(app, orgId, agentId, {
      aggregateVersion: 3,
      version: 2,
      previousVersionId: first,
    });

    const latest = await create(owner, { agentId }).expect(201);
    expect(latest.body.agentVersionId).toBe(second);
    const older = await create(owner, {
      agentId,
      agentVersionId: first,
    }).expect(201);
    expect(older.body.agentVersionId).toBe(first);

    const other = await publishedAgent(app, orgId);
    const invalid = await create(owner, {
      agentId,
      agentVersionId: other.versionId,
    }).expect(409);
    expect(invalid.body.code).toBe('AGENT_VERSION_INVALID');
    await archiveAgent(app, orgId, agentId, 5);
    const archived = await create(owner, {
      agentId,
      agentVersionId: first,
    }).expect(409);
    expect(archived.body.code).toBe('AGENT_ARCHIVED');
  });

  it('builds task trees: subtasks wait for what they depend on, within their tree', async () => {
    const parent = (await create(owner).expect(201)).body;
    const first = (await create(owner, { parentTaskId: parent.id }).expect(201))
      .body;
    const second = (
      await create(owner, {
        parentTaskId: parent.id,
        dependsOn: [first.id],
      }).expect(201)
    ).body;
    expect(first).toMatchObject({
      parentTaskId: parent.id,
      topLevelTaskId: parent.id,
      status: 'queued',
    });
    expect(second).toMatchObject({ dependsOn: [first.id], status: 'blocked' });

    const subtasks = await owner
      .get(base)
      .query({ parentTaskId: parent.id })
      .expect(200);
    expect(subtasks.body.items).toHaveLength(2);
    expect(subtasks.body.items.map((task: { id: string }) => task.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    const blocked = await owner
      .get(base)
      .query({ status: 'blocked' })
      .expect(200);
    expect(blocked.body.items.map((task: { id: string }) => task.id)).toEqual([
      second.id,
    ]);

    // Not across trees, and a top-level task has nothing to depend on.
    const otherTree = (await create(owner).expect(201)).body;
    const across = await create(owner, {
      parentTaskId: otherTree.id,
      dependsOn: [first.id],
    }).expect(409);
    expect(across.body.code).toBe('TASK_DEPENDENCY_INVALID');
    await create(owner, { dependsOn: [first.id] }).expect(409);
    await create(owner, {
      parentTaskId: parent.id,
      dependsOn: [MISSING_ID],
    }).expect(409);
  });

  it('cancels a task and everything under it, idempotently', async () => {
    const parent = (await create(owner).expect(201)).body;
    const child = (await create(owner, { parentTaskId: parent.id }).expect(201))
      .body;
    const grandchild = (
      await create(owner, { parentTaskId: child.id }).expect(201)
    ).body;

    const read = await owner.get(`${base}/${parent.id}`).expect(200);
    expect(read.headers.etag).toBe(`"${read.body.version}"`);
    await owner
      .post(`${base}/${parent.id}/cancel`)
      .set('If-Match', `"${read.body.version + 1}"`)
      .expect(412);
    const cancelled = await owner
      .post(`${base}/${parent.id}/cancel`)
      .set('If-Match', read.headers.etag)
      .expect(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      finishedAt: expect.any(String),
    });
    for (const id of [child.id, grandchild.id]) {
      expect((await owner.get(`${base}/${id}`).expect(200)).body.status).toBe(
        'cancelled',
      );
    }
    await owner.post(`${base}/${parent.id}/cancel`).expect(200);

    // A finished parent takes no new subtasks, and a cancelled task isn't retried.
    const late = await create(owner, { parentTaskId: parent.id }).expect(409);
    expect(late.body.code).toBe('TASK_PARENT_FINISHED');
    const retry = await owner.post(`${base}/${parent.id}/retry`).expect(409);
    expect(retry.body.code).toBe('TASK_INVALID_TRANSITION');
  });

  it("cancels the organization's unfinished tasks when its deletion is asked", async () => {
    const parent = (await create(owner).expect(201)).body;
    const child = (await create(owner, { parentTaskId: parent.id }).expect(201))
      .body;
    const other = (await create(owner).expect(201)).body;

    await organizationEvent(app, orgId, 'organization.deletion-requested', 2);

    for (const task of [parent, child, other]) {
      await owner
        .get(`${base}/${task.id}`)
        .expect(200)
        .expect(({ body }) => expect(body.status).toBe('cancelled'));
    }
    // Being deleted, it takes no new ones.
    expect((await create(owner).expect(409)).body.code).toBe(
      'ORGANIZATION_SUSPENDED',
    );
  });

  it('needs the task permissions in the project', async () => {
    const task = (await create(owner).expect(201)).body;
    await request(app.getHttpServer()).get(base).expect(401);

    // No role in the project: it doesn't exist.
    const outsider = await asMember(app, orgId, ['member']);
    await outsider.get(base).expect(404);

    // Viewers read; editors create and cancel; the requester is recorded.
    const viewer = await asMember(app, orgId, ['member'], {
      [projectId]: 'viewer',
    });
    await viewer.get(`${base}/${task.id}`).expect(200);
    await create(viewer).expect(403);
    await viewer.post(`${base}/${task.id}/cancel`).expect(403);

    const editor = await asMember(
      app,
      orgId,
      ['member'],
      { [projectId]: 'editor' },
      'user-2',
    );
    const mine = await create(editor).expect(201);
    expect(mine.body.requestedBy).toBe('user-2');
    await editor.post(`${base}/${task.id}/cancel`).expect(200);

    // Another project's task is a 404 here.
    const otherProject = polis.project(orgId);
    await owner
      .get(
        `/v1/organizations/${orgId}/projects/${otherProject}/tasks/${task.id}`,
      )
      .expect(404);
  });
});
