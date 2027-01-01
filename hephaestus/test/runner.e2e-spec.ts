import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { ApprovalPolicies } from '@hephaestus/policies';
import {
  AgentRuntime,
  ExecutionEventsPruner,
  ExecutionsService,
  RUNNER_OPTIONS,
  SandboxProvisioner,
  TaskRunner,
  TaskTokens,
} from '@hephaestus/runner';

import { createApp, MISSING_ID } from './app.js';
import type { FakeTaskContextSource } from './fake-knowledge.js';
import { asMember, type Client } from './auth.js';
import type { FakePolis } from './fake-polis.js';
import { FakeApprovalPolicies } from './fake-policies.js';
import {
  FakeAgentRuntime,
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
} from './fake-runner.js';
import { publishedAgent } from './agora.js';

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

describe('Running tasks (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let knowledge: FakeTaskContextSource;
  let runtime: FakeAgentRuntime;
  let approvals: FakeApprovalPolicies;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let base: string;

  beforeEach(async () => {
    runtime = new FakeAgentRuntime();
    approvals = new FakeApprovalPolicies();
    ({ app, polis, knowledge } = await createApp((builder) =>
      builder
        .overrideProvider(ApprovalPolicies)
        .useValue(approvals)
        .overrideProvider(RUNNER_OPTIONS)
        .useValue(testRunnerOptions())
        .overrideProvider(AgentRuntime)
        .useValue(runtime)
        .overrideProvider(TaskTokens)
        .useValue(new FakeTaskTokens())
        .overrideProvider(SandboxProvisioner)
        .useValue(new FakeSandboxProvisioner()),
    ));
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    base = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;
  });

  afterEach(async () => {
    await app.close();
  });

  async function queuedTask(): Promise<string> {
    const published = await publishedAgent(app, orgId, versionBody);
    const agentId = published.agentId;
    return (
      await owner
        .post(base)
        .set('idempotency-key', 'issue-7')
        .send({
          title: 'Fix the login bug',
          instructions: 'Users with uppercase emails cannot sign in.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
        })
        .expect(201)
    ).body.id;
  }

  it('gives the agent the brief as given, with the text from outside apart', async () => {
    const published = await publishedAgent(app, orgId, versionBody);
    const input = {
      name: 'issue.title',
      source: 'GitHub issue #12',
      value: 'Login fails',
    };
    await owner
      .post(base)
      .set('idempotency-key', 'with-untrusted')
      .send({
        title: 'Fix {{issue.title}}',
        description: 'The issue: {{issue.title}}',
        agentId: published.agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        untrustedInputs: [input],
      })
      .expect(201);
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    // The runtime marks it as data (briefOf); people see it filled in.
    expect(runtime.runs.at(-1)?.task).toMatchObject({
      title: 'Fix {{issue.title}}',
      description: 'The issue: {{issue.title}}',
      untrustedInputs: [input],
    });
  });

  it('gives the agent the knowledge pinned on its task', async () => {
    const itemId = knowledge.add({
      id: '0195f2a0-0000-7000-8000-0000000000d1',
      title: 'Emails are case-insensitive',
      type: 'convention',
      body: 'Compare emails lowercased.',
      version: 2,
    });
    const published = await publishedAgent(app, orgId, versionBody);
    await owner
      .post(base)
      .set('idempotency-key', 'with-knowledge')
      .send({
        title: 'Fix the login bug',
        instructions: 'Users with uppercase emails cannot sign in.',
        agentId: published.agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        context: [{ kind: 'knowledge', itemId }],
      })
      .expect(201);
    // Changed in Seshat since: the run still gets what the task pinned.
    knowledge.add({ id: itemId, title: 'Changed', version: 3 });
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    expect(runtime.runs.at(-1)?.context).toEqual([
      {
        kind: 'knowledge',
        itemId,
        version: 2,
        type: 'convention',
        title: 'Emails are case-insensitive',
        body: 'Compare emails lowercased.',
        truncated: false,
        fileName: null,
      },
    ]);
  });

  it('runs a task and lists its executions', async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    await owner
      .get(`${base}/${taskId}`)
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('succeeded'));
    const executions = await owner
      .get(`${base}/${taskId}/executions`)
      .expect(200);
    expect(executions.body).toEqual({
      items: [
        {
          id: expect.any(String),
          taskId,
          attempt: 1,
          number: 1,
          status: 'completed',
          failureReason: null,
          error: null,
          summary: 'Done.',
          routineRuns: [],
          // The fake runtime calls no model.
          usage: {
            modelCalls: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            costUsd: null,
          },
          repository: null,
          // Its agent version needs no sandbox.
          sandbox: null,
          scaffold: null,
          // Nothing to keep without a sandbox.
          workspace: { restoredFrom: null, kept: null, notKept: null },
          // Not tracing in tests (no OTLP endpoint).
          agentReviews: [],
          traceId: null,
          startedAt: expect.any(String),
          endedAt: expect.any(String),
        },
      ],
      nextCursor: null,
    });
    expect(runtime.runs[0].task).toMatchObject({
      id: taskId,
      title: 'Fix the login bug',
    });
  });

  it('needs task:read in the project to list executions', async () => {
    const taskId = await queuedTask();
    const path = `${base}/${taskId}/executions`;

    await request(app.getHttpServer()).get(path).expect(401);
    await (await asMember(app, orgId, ['member'])).get(path).expect(404);
    await (
      await asMember(app, orgId, ['member'], { [projectId]: 'viewer' })
    )
      .get(path)
      .expect(200);
    await owner.get(`${base}/${MISSING_ID}/executions`).expect(404);
    const otherProject = polis.project(orgId);
    await owner
      .get(
        `/v1/organizations/${orgId}/projects/${otherProject}/tasks/${taskId}/executions`,
      )
      .expect(404);
  });

  it("follows an execution's activity over HTTP, with task:read", async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const [execution] = (
      await owner.get(`${base}/${taskId}/executions`).expect(200)
    ).body.items;
    const path = `${base}/${taskId}/executions/${execution.id}/events`;

    const all = await owner.get(path).expect(200);
    expect(all.body.executionStatus).toBe('completed');
    expect(all.body.items[0]).toEqual({
      sequence: 1,
      type: 'log',
      level: 'info',
      message: 'Execution started (attempt 1)',
      toolName: null,
      input: null,
      output: null,
      text: null,
      inputTokens: null,
      outputTokens: null,
      createdAt: expect.any(String),
    });
    expect(all.body.items.at(-1)).toMatchObject({ message: 'Completed' });
    expect(all.body.nextAfter).toBe(all.body.items.length);

    // From a point on, a page at a time.
    const later = await owner.get(`${path}?after=2&limit=1`).expect(200);
    expect(
      later.body.items.map((e: { sequence: number }) => e.sequence),
    ).toEqual([3]);
    expect(later.body.nextAfter).toBe(3);

    // A viewer of the project reads it; nobody else, nor another task's route.
    await (
      await asMember(app, orgId, ['member'], { [projectId]: 'viewer' })
    )
      .get(path)
      .expect(200);
    await (await asMember(app, orgId, ['member'])).get(path).expect(404);
    await owner
      .get(`${base}/${MISSING_ID}/executions/${execution.id}/events`)
      .expect(404);
    await owner
      .get(`${base}/${taskId}/executions/${MISSING_ID}/events`)
      .expect(404);
    await owner.get(`${path}?after=-1`).expect(400);
  });

  it("streams an execution's activity as server-sent events, resuming after Last-Event-ID", async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const [execution] = (
      await owner.get(`${base}/${taskId}/executions`).expect(200)
    ).body.items;
    const path = `${base}/${taskId}/executions/${execution.id}/events`;
    const all = (await owner.get(path).expect(200)).body.items as {
      sequence: number;
    }[];

    const streamed = await owner
      .get(`${path}/stream`)
      .buffer(true)
      .parse(text)
      .expect(200)
      .expect('content-type', /text\/event-stream/);
    const frames = framesOf(streamed.body as string);
    expect(frames.filter((f) => f.event === 'activity')).toHaveLength(
      all.length,
    );
    expect(frames[0]).toMatchObject({ id: '1', event: 'activity' });
    expect(JSON.parse(frames[0].data)).toMatchObject({
      sequence: 1,
      message: 'Execution started (attempt 1)',
    });
    expect(frames.at(-1)).toEqual({
      event: 'end',
      data: JSON.stringify({ executionStatus: 'completed' }),
    });

    // A reconnect resumes after the last event it saw (over `after`).
    const resumed = await owner
      .get(`${path}/stream?after=1`)
      .set('last-event-id', '2')
      .buffer(true)
      .parse(text)
      .expect(200);
    const ids = framesOf(resumed.body as string)
      .filter((f) => f.event === 'activity')
      .map((f) => Number(f.id));
    expect(ids[0]).toBe(3);
    expect(ids).toHaveLength(all.length - 2);

    await (
      await asMember(app, orgId, ['member'])
    )
      .get(`${path}/stream`)
      .expect(404);
    await owner
      .get(`${base}/${taskId}/executions/${MISSING_ID}/events/stream`)
      .expect(404);
  });

  it('deletes the activity of executions that ended past the retention', async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const [execution] = (
      await owner.get(`${base}/${taskId}/executions`).expect(200)
    ).body.items;
    const path = `${base}/${taskId}/executions/${execution.id}/events`;
    const kept = (await owner.get(path).expect(200)).body.items.length;
    expect(kept).toBeGreaterThan(0);

    const pruner = app.get(ExecutionEventsPruner);
    // Within the 90 days: kept.
    expect(await pruner.prune()).toBe(0);
    // 91 days later: gone, the execution and its task kept.
    const later = new Date(Date.now() + 91 * 24 * 60 * 60_000);
    expect(await pruner.prune(later)).toBe(kept);
    expect((await owner.get(path).expect(200)).body.items).toEqual([]);
    await owner.get(`${base}/${taskId}`).expect(200);
  });

  it("lists the knowledge a task's executions used, merging repeats, with task:read", async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const [execution] = (
      await owner.get(`${base}/${taskId}/executions`).expect(200)
    ).body.items;
    const item = '0193a1b2-c3d4-7e5f-8a9b-00000000aa01';
    const concept = '0193a1b2-c3d4-7e5f-8a9b-00000000aa02';
    const activity = app.get(ExecutionsService).activityFor(execution.id);
    activity.knowledgeUsed([
      {
        source: 'seshat',
        refId: item,
        version: 2,
        kind: 'decision',
        title: 'Use Postgres',
        use: 'found',
      },
    ]);
    activity.knowledgeUsed([
      {
        source: 'seshat',
        refId: item,
        version: 2,
        kind: null,
        title: null,
        use: 'read',
      },
      {
        source: 'episteme',
        refId: concept,
        version: 1,
        kind: 'concept',
        title: 'P1 incident',
        use: 'read',
      },
    ]);
    activity.knowledgeUsed([
      {
        source: 'seshat',
        refId: item,
        version: 2,
        kind: 'decision',
        title: 'Use Postgres',
        use: 'found',
      },
    ]);
    await activity.flush();
    const path = `${base}/${taskId}/knowledge-used`;

    const page = await owner.get(path).expect(200);
    expect(page.body).toEqual({
      items: [
        {
          executionId: execution.id,
          source: 'seshat',
          refId: item,
          version: 2,
          kind: 'decision',
          title: 'Use Postgres',
          use: 'read',
          uses: 3,
          firstUsedAt: expect.any(String),
          lastUsedAt: expect.any(String),
        },
        expect.objectContaining({
          source: 'episteme',
          refId: concept,
          use: 'read',
          uses: 1,
        }),
      ],
      nextCursor: null,
    });
    const first = await owner.get(`${path}?limit=1`).expect(200);
    expect(first.body.items).toHaveLength(1);
    const second = await owner
      .get(
        `${path}?limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(200);
    expect(second.body.items[0].refId).toBe(concept);

    await (
      await asMember(app, orgId, ['member'], { [projectId]: 'viewer' })
    )
      .get(path)
      .expect(200);
    await (await asMember(app, orgId, ['member'])).get(path).expect(404);
    await owner.get(`${base}/${MISSING_ID}/knowledge-used`).expect(404);
  });

  it('lists and reads the artifacts a task produced', async () => {
    const taskId = await queuedTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    const task = await owner.get(`${base}/${taskId}`).expect(200);
    const list = await owner.get(`${base}/${taskId}/artifacts`).expect(200);
    expect(list.body).toEqual({
      items: [
        {
          id: task.body.primaryArtifactId,
          organizationId: orgId,
          projectId,
          taskId,
          executionId: expect.any(String),
          agentVersionId: task.body.agentVersionId,
          kind: 'text',
          status: 'final',
          primary: true,
          revisionOf: null,
          deliverableKey: null,
          title: 'Answer',
          // Made from the agent's final answer.
          metadata: { 'aether-os.final-answer': 'true' },
          // Neither the task nor policy required approval.
          approvalRequiredBy: [],
          review: null,
          format: 'markdown',
          content: 'Done.',
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
          version: 2,
        },
        // Verification is part of every run: no criteria, nothing to check.
        expect.objectContaining({
          kind: 'verification',
          title: 'Verification, round 1',
          status: 'final',
          primary: false,
          round: 1,
          results: [],
        }),
      ],
      nextCursor: null,
    });
    await owner
      .get(`${base}/${taskId}/artifacts`)
      .query({ status: 'partial' })
      .expect(200)
      .expect(({ body }) => expect(body.items).toEqual([]));

    const artifactPath = `${base}/${taskId}/artifacts/${task.body.primaryArtifactId}`;
    const one = await owner.get(artifactPath).expect(200);
    expect(one.body).toEqual(list.body.items[0]);

    // Task permissions in the project; another task's or project's is a 404.
    await (
      await asMember(app, orgId, ['member'])
    )
      .get(artifactPath)
      .expect(404);
    await (
      await asMember(app, orgId, ['member'], { [projectId]: 'viewer' })
    )
      .get(artifactPath)
      .expect(200);
    await owner.get(`${base}/${taskId}/artifacts/${MISSING_ID}`).expect(404);
    await owner
      .get(`${base}/${MISSING_ID}/artifacts/${task.body.primaryArtifactId}`)
      .expect(404);
  });

  it('keeps an artifact as a draft when policy requires approval', async () => {
    approvals.requiredKinds = ['text'];
    const published = await publishedAgent(app, orgId, versionBody);
    const taskId = (
      await owner
        .post(base)
        .set('idempotency-key', 'policy-review')
        .send({
          title: 'Write it up',
          instructions: 'Policy decides.',
          agentId: published.agentId,
          serviceAccountId: SERVICE_ACCOUNT,
        })
        .expect(201)
    ).body.id;
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    // The task itself requires nothing; policy does.
    const task = await owner.get(`${base}/${taskId}`).expect(200);
    expect(task.body).toMatchObject({
      status: 'awaiting_review',
      review: { artifactKinds: [] },
    });
    const items = (await owner.get(`${base}/${taskId}/artifacts`).expect(200))
      .body.items as {
      kind: string;
      status: string;
      approvalRequiredBy: unknown[];
    }[];
    const draft = items.find((artifact) => artifact.kind === 'text')!;
    expect(draft).toMatchObject({
      status: 'draft',
      approvalRequiredBy: [
        {
          source: 'policy',
          policyId: 'themis:set-1/v1',
          reason: 'This needs a person.',
        },
      ],
    });
    // Verification artifacts are never asked about, never drafts.
    expect(
      items.find((artifact) => artifact.kind === 'verification'),
    ).toMatchObject({ status: 'final', approvalRequiredBy: [] });
    expect(approvals.asked).toHaveLength(1);
    expect(approvals.asked[0]).toMatchObject({
      artifact: { kind: 'text', primary: true },
      task: { id: taskId, topLevelTaskId: taskId, reviewKinds: [] },
      run: { organizationId: orgId, projectId, agentId: published.agentId },
    });
  });

  it('reviews drafts over HTTP, with task:approve in the project', async () => {
    // As queuedTask, but every artifact needs approval.
    const published = await publishedAgent(app, orgId, versionBody);
    const agentId = published.agentId;
    const taskId = (
      await owner
        .post(base)
        .set('idempotency-key', 'reviewed')
        .send({
          title: 'Write it up',
          instructions: 'For review.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
          review: { artifactKinds: ['*'] },
        })
        .expect(201)
    ).body.id;
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    const task = await owner.get(`${base}/${taskId}`).expect(200);
    expect(task.body).toMatchObject({
      status: 'awaiting_review',
      review: { artifactKinds: ['*'] },
      reviewRound: 1,
    });
    const [draft] = (await owner.get(`${base}/${taskId}/artifacts`).expect(200))
      .body.items;
    expect(draft.approvalRequiredBy).toEqual([
      { source: 'task', policyId: null, reason: null },
    ]);
    const path = `${base}/${taskId}/artifacts/${draft.id}`;

    // Editors can't review; approvers can. Requesting changes needs comments.
    const editor = await asMember(app, orgId, ['member'], {
      [projectId]: 'editor',
    });
    await editor.post(`${path}/approve`).send({}).expect(403);
    const approver = await asMember(
      app,
      orgId,
      ['member'],
      { [projectId]: 'approver' },
      'approver-1',
    );
    await approver
      .post(`${path}/request-changes`)
      .send({ comments: [] })
      .expect(400);

    const approved = await approver
      .post(`${path}/approve`)
      .send({ comment: 'Good.' })
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'final',
      review: {
        decision: 'approved',
        comments: [{ body: 'Good.' }],
        decidedBy: 'approver-1',
      },
    });
    await owner
      .get(`${base}/${taskId}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          status: 'succeeded',
          primaryArtifactId: draft.id,
        }),
      );
    const again = await approver.post(`${path}/reject`).send({}).expect(409);
    expect(again.body.code).toBe('ARTIFACT_NOT_DRAFT');
  });
});

/** A whole response body as text (supertest's parser for a stream). */
function text(
  response: request.Response,
  callback: (error: Error | null, body: string) => void,
): void {
  const stream = response as unknown as NodeJS.ReadableStream;
  let body = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => (body += chunk));
  stream.on('end', () => callback(null, body));
}

/** A server-sent events body's frames (comments left out). */
function framesOf(
  body: string,
): { id?: string; event?: string; data: string }[] {
  return body
    .split('\n\n')
    .map((frame) => frame.split('\n').filter((line) => !line.startsWith(':')))
    .filter((lines) => lines.some((line) => line.length > 0))
    .map((lines) => {
      const frame: { id?: string; event?: string; data: string } = { data: '' };
      for (const line of lines) {
        const [field, ...rest] = line.split(': ');
        const value = rest.join(': ');
        if (field === 'id') frame.id = value;
        else if (field === 'event') frame.event = value;
        else if (field === 'data') frame.data = value;
      }
      return frame;
    });
}
