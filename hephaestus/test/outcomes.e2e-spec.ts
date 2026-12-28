import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox } from '@hephaestus/core';
import { ApprovalPolicies } from '@hephaestus/policies';
import {
  AgentRuntime,
  RUNNER_OPTIONS,
  SandboxProvisioner,
  TaskRunner,
  TaskTokens,
} from '@hephaestus/runner';

import { publishedAgent } from './agora.js';
import { createApp, MISSING_ID } from './app.js';
import { asMember, type Client } from './auth.js';
import type { FakeTaskContextSource } from './fake-knowledge.js';
import type { FakePolis } from './fake-polis.js';
import { FakeApprovalPolicies } from './fake-policies.js';
import {
  FakeAgentRuntime,
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
} from './fake-runner.js';
import { tokens } from './tokens.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const versionBody = {
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: ['chat'],
  tools: [],
  skills: [
    { name: 'triage', version: '1.2.0', enabled: true },
    { name: 'unused', version: '1.0.0', enabled: true },
  ],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
};

/** The signals agent outcomes are measured from (docs/outcomes.md, step 1). */
describe('Outcome signals (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let knowledge: FakeTaskContextSource;
  let runtime: FakeAgentRuntime;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let base: string;

  beforeEach(async () => {
    runtime = new FakeAgentRuntime();
    ({ app, polis, knowledge } = await createApp((builder) =>
      builder
        .overrideProvider(ApprovalPolicies)
        .useValue(new FakeApprovalPolicies())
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

  const published = async (eventType: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message FROM outbox WHERE routing_key = $1 ORDER BY created_at`,
          [eventType],
        )) as {
        message: {
          aggregateId: string;
          aggregateVersion: number;
          payload: Record<string, unknown>;
        };
      }[]
    ).map((row) => row.message);

  async function task(
    key: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const { agentId } = await publishedAgent(app, orgId, versionBody);
    return (
      await owner
        .post(base)
        .set('idempotency-key', key)
        .send({
          title: 'Fix the login bug',
          description: 'Users with uppercase emails cannot sign in.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
          ...extra,
        })
        .expect(201)
    ).body.id;
  }

  async function run(): Promise<void> {
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
  }

  it('takes one rating per person of a finished task, and tells it without the comment', async () => {
    const taskId = await task('rated');
    const feedback = `${base}/${taskId}/feedback`;

    // Not before it's finished.
    await owner
      .put(`${feedback}/mine`)
      .send({ rating: 'good' })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('TASK_NOT_FINISHED'));
    await run();

    const rated = await owner
      .put(`${feedback}/mine`)
      .send({ rating: 'bad', comment: '  Missed the second form.  ' })
      .expect(200);
    expect(rated.body).toMatchObject({
      taskId,
      rating: 'bad',
      comment: 'Missed the second form.',
      givenBy: 'user-1',
    });
    // The same rating again changes only the comment, and tells nothing.
    await owner
      .put(`${feedback}/mine`)
      .send({ rating: 'bad', comment: 'Missed both forms.' })
      .expect(200);
    await owner
      .put(`${feedback}/mine`)
      .send({ rating: 'good' })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ id: rated.body.id, comment: null }),
      );
    const viewer = await asMember(
      app,
      orgId,
      ['member'],
      { [projectId]: 'viewer' },
      'user-2',
    );
    await viewer.put(`${feedback}/mine`).send({ rating: 'bad' }).expect(200);
    await viewer.get(`${feedback}/mine`).expect(200);

    const page = await owner.get(feedback).expect(200);
    expect(page.body).toMatchObject({ good: 1, bad: 1 });
    expect(page.body.items).toHaveLength(2);

    const { agentVersionId } = (await owner.get(`${base}/${taskId}`)).body;
    const recorded = await published('task.feedback-recorded');
    expect(recorded.map((event) => event.payload)).toEqual([
      {
        feedbackId: rated.body.id,
        taskId,
        agentVersionId,
        rating: 'bad',
        previousRating: null,
      },
      {
        feedbackId: rated.body.id,
        taskId,
        agentVersionId,
        rating: 'good',
        previousRating: 'bad',
      },
      expect.objectContaining({ rating: 'bad', previousRating: null }),
    ]);
    expect(recorded.map((event) => event.aggregateVersion)).toEqual([1, 2, 1]);
    expect(JSON.stringify(recorded)).not.toContain('forms');

    // Withdrawn: told once, then nothing is left.
    await owner.delete(`${feedback}/mine`).expect(204);
    await owner.delete(`${feedback}/mine`).expect(204);
    await owner.get(`${feedback}/mine`).expect(404);
    expect(
      (await published('task.feedback-withdrawn')).map((e) => e.payload),
    ).toEqual([
      {
        feedbackId: rated.body.id,
        taskId,
        agentVersionId,
        rating: 'good',
      },
    ]);

    // An erased person's rating stays, without who gave it.
    await app.get(EventInbox).receive('pistis', {
      eventId: uuidv7(),
      eventType: 'user.deleted',
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 3,
      occurredAt: new Date(),
      organizationId: null,
      projectId: null,
      actor: null,
      payload: { userId: 'user-2' },
    });
    expect((await owner.get(feedback).expect(200)).body).toMatchObject({
      items: [{ rating: 'bad', givenBy: null }],
      good: 0,
      bad: 1,
    });
  });

  it('takes ratings only from people who can read the task', async () => {
    const taskId = await task('refused');
    await run();
    const feedback = `${base}/${taskId}/feedback`;
    const account = request.agent(app.getHttpServer()).set(
      'authorization',
      `Bearer ${await tokens.user({
        sub: SERVICE_ACCOUNT,
        subType: 'service_account',
        organizationId: orgId,
        roles: ['member'],
        projectRoles: { [projectId]: 'editor' },
      })}`,
    );
    await account.put(`${feedback}/mine`).send({ rating: 'good' }).expect(403);
    const outsider = await asMember(app, orgId, ['member'], {}, 'user-3');
    await outsider.put(`${feedback}/mine`).send({ rating: 'good' }).expect(404);
    await owner.put(`${feedback}/mine`).send({ rating: 'fine' }).expect(400);
    await owner
      .put(`${feedback}/mine`)
      .send({ rating: 'good', comment: 'x'.repeat(2001) })
      .expect(400);
    await owner
      .put(`${base}/${MISSING_ID}/feedback/mine`)
      .send({ rating: 'good' })
      .expect(404);
  });

  it('records what a finished task used and how long it waited', async () => {
    const itemId = knowledge.add({
      id: '0195f2a0-0000-7000-8000-0000000000d1',
      title: 'Emails are case-insensitive',
      type: 'convention',
      body: 'Compare emails lowercased.',
      version: 2,
    });
    const found = '0193a1b2-c3d4-7e5f-8a9b-00000000aa01';
    const concept = '0193a1b2-c3d4-7e5f-8a9b-00000000aa02';
    runtime.behaviour = async (input) => {
      const activity = input.activity!;
      activity.toolCall({ toolName: 'skill', input: { name: 'triage' } });
      activity.toolCall({
        toolName: 'skill_read',
        input: { skillName: 'skills/triage', path: 'references/a.md' },
      });
      activity.toolCall({ toolName: 'skill', input: { name: 'elsewhere' } });
      activity.knowledgeUsed([
        {
          source: 'seshat',
          refId: found,
          version: 1,
          kind: 'decision',
          title: 'Use Postgres',
          use: 'found',
        },
        {
          source: 'seshat',
          refId: found,
          version: 3,
          kind: null,
          title: null,
          use: 'read',
        },
        {
          source: 'episteme',
          refId: concept,
          version: 0,
          kind: 'concept',
          title: 'P1 incident',
          use: 'found',
        },
      ]);
      await activity.flush();
      return { outcome: 'completed', summary: 'Done.' };
    };
    const taskId = await task('measured', {
      context: [{ kind: 'knowledge', itemId }],
      review: { artifactKinds: ['*'] },
    });
    await run();
    expect(await published('task.outcome-recorded')).toEqual([]);

    // Waiting for a person for a minute and a half.
    await app
      .get(DataSource)
      .query(
        `UPDATE tasks SET status_since = now() - interval '90 seconds' WHERE id = $1`,
        [taskId],
      );
    const [draft] = (await owner.get(`${base}/${taskId}/artifacts`)).body.items;
    await owner
      .post(`${base}/${taskId}/artifacts/${draft.id}/approve`)
      .send({})
      .expect(200);

    const { agentVersionId } = (await owner.get(`${base}/${taskId}`)).body;
    const [outcome] = await published('task.outcome-recorded');
    expect(outcome.aggregateVersion).toBe(1);
    expect(outcome.aggregateId).not.toBe(taskId);
    expect(outcome.payload).toEqual({
      taskId,
      agentVersionId,
      status: 'succeeded',
      executions: 1,
      pausedSeconds: 0,
      reviewWaitSeconds: expect.any(Number),
      skills: [{ name: 'triage', version: '1.2.0' }],
      knowledge: [
        { source: 'seshat', refId: itemId, version: 2, use: 'pinned' },
        { source: 'seshat', refId: found, version: 3, use: 'read' },
        { source: 'episteme', refId: concept, version: null, use: 'found' },
      ],
    });
    expect(outcome.payload.reviewWaitSeconds).toBeGreaterThanOrEqual(90);
    expect(outcome.payload.reviewWaitSeconds).toBeLessThan(120);
  });

  it("announces finished tasks' whole outcomes for the backfill, to platform operators only", async () => {
    runtime.behaviour = () =>
      Promise.resolve({ outcome: 'completed', summary: 'Done.' });
    const reviewed = await task('announced-reviewed', {
      review: { artifactKinds: ['*'] },
    });
    await run();
    const [draft] = (await owner.get(`${base}/${reviewed}/artifacts`)).body
      .items;
    await owner
      .post(`${base}/${reviewed}/artifacts/${draft.id}/approve`)
      .send({})
      .expect(200);
    await owner
      .put(`${base}/${reviewed}/feedback/mine`)
      .send({ rating: 'good' })
      .expect(200);
    const cancelled = await task('announced-cancelled');
    await owner.post(`${base}/${cancelled}/cancel`).send({}).expect(200);
    // Not finished: left out.
    runtime.behaviour = () => new Promise(() => {});
    await task('announced-running');

    const announce = (token: string, query = '') =>
      request(app.getHttpServer())
        .post(`/v1/task-outcomes/announce${query}`)
        .set('authorization', `Bearer ${token}`);
    await announce(
      await tokens.user({ organizationId: orgId, roles: ['owner'] }),
    ).expect(403);
    await announce(await tokens.service('agora', ['platform:read'])).expect(
      403,
    );
    const operator = await tokens.service('operator', ['platform:manage']);
    expect(
      (await announce(operator, `?organizationId=${MISSING_ID}`).expect(200))
        .body,
    ).toEqual({ announced: 0 });
    expect((await announce(operator).expect(200)).body).toEqual({
      announced: 2,
    });

    const announced = await published('task.outcome-announced');
    const byTask = new Map(
      announced.map((event) => [event.payload.taskId, event]),
    );
    const { agentId, agentVersionId, version } = (
      await owner.get(`${base}/${reviewed}`)
    ).body;
    expect(byTask.get(reviewed)).toMatchObject({
      aggregateId: reviewed,
      aggregateVersion: version,
      payload: {
        taskId: reviewed,
        topLevelTaskId: reviewed,
        parentTaskId: null,
        agentId,
        agentVersionId,
        taskTemplateId: null,
        requestedBy: 'user-1',
        status: 'succeeded',
        failureReason: null,
        verification: { rounds: 1, firstRoundPassed: true, checked: false },
        agentReviews: { rounds: 0, blocking: 0 },
        decisions: { approvals: 1, rejections: 0, changesRequested: 0 },
        pullRequest: null,
        feedback: { good: 1, bad: 0 },
        executions: 1,
        pausedSeconds: 0,
        skills: [],
        knowledge: [],
      },
    });
    expect(byTask.get(cancelled)?.payload).toMatchObject({
      status: 'cancelled',
      verification: { rounds: 0, firstRoundPassed: null, checked: false },
      executions: 0,
    });
  });

  it('records a cancelled task too', async () => {
    const taskId = await task('cancelled');
    await owner.post(`${base}/${taskId}/cancel`).send({}).expect(200);
    const outcomes = await published('task.outcome-recorded');
    expect(outcomes.map((event) => event.payload)).toEqual([
      expect.objectContaining({
        taskId,
        status: 'cancelled',
        executions: 0,
        skills: [],
        knowledge: [],
      }),
    ]);
  });
});
