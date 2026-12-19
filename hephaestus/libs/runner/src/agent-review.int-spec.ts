import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { actingAs, testPrincipal } from '@aether-os/krepis/testing';
import { ArtifactsService, ReviewsService } from '@hephaestus/artifacts';
import type { ApiTypes } from '@hephaestus/core';
import { BudgetExceededError } from '@hephaestus/models';
import { TasksService } from '@hephaestus/tasks';

import { publishedAgent } from '../../../test/agora.js';
import type { FakePolis } from '../../../test/fake-polis.js';
import {
  FakeAgentRuntime,
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
  untilAborted,
} from '../../../test/fake-runner.js';
import { createTestingModuleWith } from '../../../test/testing-module.js';
import {
  AgentRuntime,
  type AgentReviewRequest,
  type AgentRunInput,
} from './agent-runtime.js';
import { ExecutionHistory } from './execution-history.js';
import { RunnerFailure } from './runner.errors.js';
import { RunnerModule } from './runner.module.js';
import { RUNNER_OPTIONS } from './runner.options.js';
import { SandboxProvisioner } from './sandbox-provisioner.js';
import { TaskRunner } from './task-runner.js';
import { TaskTokens } from './task-tokens.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';

const finding = (
  severity: 'blocking' | 'note',
  problem = 'Something is off',
): ApiTypes.AgentReviewFinding => ({
  severity,
  problem,
  file: null,
  line: null,
  evidence: null,
});

describe('Agent reviews (Postgres)', () => {
  let moduleRef: TestingModule;
  let polis: FakePolis;
  let runtime: FakeAgentRuntime;
  let sandboxes: FakeSandboxProvisioner;
  let tokens: FakeTaskTokens;
  let organizationId: string;
  let projectId: string;
  let tasks: TasksService;
  let key = 0;
  /** What the reviewing agent does, one per run; the last repeats. */
  let reviewing: ((
    review: AgentReviewRequest,
    input: AgentRunInput,
  ) => unknown)[];
  /** The working agent's runs. */
  let working: AgentRunInput[];

  const passes = (review: AgentReviewRequest) =>
    review.submit({ outcome: 'passed', summary: 'Good.', findings: [] });
  const sendsBack = (review: AgentReviewRequest) =>
    review.submit({
      outcome: 'changes_requested',
      summary: 'Not yet.',
      findings: [finding('blocking'), finding('note', 'Nice to have')],
    });

  async function setUp(options: Parameters<typeof testRunnerOptions>[0] = {}) {
    runtime = new FakeAgentRuntime();
    sandboxes = new FakeSandboxProvisioner();
    tokens = new FakeTaskTokens();
    reviewing = [passes];
    working = [];
    ({ moduleRef, polis } = await createTestingModuleWith(
      (builder) =>
        builder
          .overrideProvider(RUNNER_OPTIONS)
          .useValue(testRunnerOptions({ maxExecutions: 1, ...options }))
          .overrideProvider(AgentRuntime)
          .useValue(runtime)
          .overrideProvider(TaskTokens)
          .useValue(tokens)
          .overrideProvider(SandboxProvisioner)
          .useValue(sandboxes),
      RunnerModule,
    ));
    organizationId = polis.organization();
    projectId = polis.project(organizationId);
    tasks = actingAs(moduleRef.get(TasksService), owner());
    runtime.behaviour = async (input) => {
      if (input.review) {
        const next = reviewing.length > 1 ? reviewing.shift()! : reviewing[0];
        await next(input.review, input);
        return { outcome: 'completed', summary: 'Reviewed.' };
      }
      working.push(input);
      return { outcome: 'completed', summary: `Version ${working.length}` };
    };
  }

  beforeEach(() => setUp());
  afterEach(async () => {
    await moduleRef.close();
  });

  const owner = () =>
    testPrincipal({
      sub: 'user-1',
      subType: 'user',
      organizationId,
      organizationRoles: ['owner'],
      scopes: [],
    });

  const agent = () =>
    publishedAgent(moduleRef, organizationId, {
      instructions: 'Do it.',
      model: { provider: 'scripted', model: 'scripted-model' },
      capabilities: ['code'],
      tools: [],
      skills: [],
      runtime: {
        provider: 'mastra',
        executionMode: 'standard',
        sandboxRequired: true,
      },
    });

  async function reviewedTask(
    options: {
      artifactKinds?: string[];
      maxRounds?: number;
      acceptanceCriteria?: ApiTypes.AcceptanceCriterionRequest[];
    } = {},
  ) {
    const worker = await agent();
    const reviewer = await agent();
    const { task } = await tasks.create(
      organizationId,
      projectId,
      {
        title: 'Write it',
        instructions: 'Well.',
        agentId: worker.agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        acceptanceCriteria: options.acceptanceCriteria,
        review: {
          artifactKinds: options.artifactKinds ?? ['*'],
          agent: {
            agentId: reviewer.agentId,
            ...(options.maxRounds ? { maxRounds: options.maxRounds } : {}),
          },
        },
      },
      `key-${++key}`,
    );
    return { task, reviewer };
  }

  async function runOnce() {
    const runner = moduleRef.get(TaskRunner);
    await runner.tick();
    await runner.drain();
  }

  const task = (id: string) => tasks.findById(organizationId, projectId, id);
  const executions = async (id: string) =>
    (
      await moduleRef
        .get(ExecutionHistory)
        .list(organizationId, projectId, id, { limit: 10 })
    ).items;
  const reviewsOf = async (id: string) =>
    (await executions(id)).flatMap((execution) => execution.agentReviews);
  const events = async (eventType: string) =>
    (
      (await moduleRef
        .get(DataSource)
        .query(
          `SELECT message->'payload' AS payload FROM outbox WHERE routing_key = $1 ORDER BY created_at, id`,
          [eventType],
        )) as { payload: Record<string, unknown> }[]
    ).map((row) => row.payload);

  it('pins the reviewing agent, and gives a passed result to a person', async () => {
    const { task: created, reviewer } = await reviewedTask();
    expect(created.review.agent).toEqual({
      agentId: reviewer.agentId,
      agentVersionId: reviewer.versionId,
      maxRounds: 2,
    });

    await runOnce();

    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
    expect(working).toHaveLength(1);
    const run = runtime.runs.find((r) => r.review)!;
    expect(run.agentVersion.id).toBe(reviewer.versionId);
    expect(run.review).toMatchObject({ summary: 'Version 1', earlier: [] });
    // Its own token, so Pylon meters its calls to it; its own sandbox.
    expect(tokens.issued).toContainEqual(
      expect.objectContaining({
        taskId: created.id,
        agentId: reviewer.agentId,
        agentVersionId: reviewer.versionId,
      }),
    );
    expect(sandboxes.provisioned).toHaveLength(2);
    expect(sandboxes.releases.map((release) => release.purpose)).toEqual([
      'review',
      undefined,
    ]);
    expect(await reviewsOf(created.id)).toEqual([
      {
        round: 1,
        agentId: reviewer.agentId,
        agentVersionId: reviewer.versionId,
        outcome: 'passed',
        sentBack: false,
        summary: 'Good.',
        findings: [],
        reason: null,
        reviewedAt: expect.any(String),
      },
    ]);
    expect(await events('task.agent-reviewed')).toEqual([
      expect.objectContaining({
        taskId: created.id,
        agentVersionId: created.agentVersionId,
        reviewerAgentId: reviewer.agentId,
        outcome: 'passed',
        blocking: 0,
      }),
    ]);
  });

  it('sends only blocking findings back, and reviews the next version', async () => {
    reviewing = [sendsBack, passes];
    const { task: created } = await reviewedTask();

    await runOnce();

    expect(working.map((run) => run.findings)).toEqual([
      [],
      [finding('blocking')],
    ]);
    const second = runtime.runs.filter((r) => r.review)[1];
    expect(second.review!.summary).toBe('Version 2');
    expect(second.review!.earlier).toHaveLength(1);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
    expect(
      (await events('task.status-changed'))
        .filter((event) => event.taskId === created.id)
        .map((event) => [event.to, event.reason]),
    ).toContainEqual(['running', 'agent-review']);
  });

  it('gives the result to a person with the open findings after the last round', async () => {
    reviewing = [sendsBack];
    const { task: created } = await reviewedTask();

    await runOnce();

    expect(working).toHaveLength(3);
    expect((await reviewsOf(created.id)).map((r) => r.sentBack)).toEqual([
      true,
      true,
      false,
    ]);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
      failureReason: null,
    });
  });

  it('counts its rounds apart from failed checks, and keeps findings while they fail', async () => {
    sandboxes.commands.set('test', [
      { exitCode: 0 },
      { exitCode: 1, output: 'broken' },
      { exitCode: 0 },
      { exitCode: 1, output: 'broken' },
      { exitCode: 0 },
    ]);
    reviewing = [sendsBack, sendsBack, passes];
    const { task: created } = await reviewedTask({
      acceptanceCriteria: [
        {
          key: 'T',
          description: 'Tests pass',
          check: { type: 'command', command: 'test' },
        },
      ],
    });

    await runOnce();

    // Two sent back, two failed checks: five runs, with 3 rounds of checks.
    expect(working).toHaveLength(5);
    expect(working[2].failedChecks).toHaveLength(1);
    expect(working[2].findings).toEqual([finding('blocking')]);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
  });

  it('says the result was not reviewed when the agent gives no answer', async () => {
    reviewing = [() => undefined];
    const { task: created } = await reviewedTask();

    await runOnce();

    // Tried twice, then to the person, never as passed.
    expect(runtime.runs.filter((r) => r.review)).toHaveLength(2);
    expect(await reviewsOf(created.id)).toMatchObject([
      {
        outcome: 'not_reviewed',
        sentBack: false,
        reason: expect.stringContaining('without submitting a review'),
      },
    ]);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
  });

  it.each([
    ['a budget that ran out', () => new BudgetExceededError('agent', 'a')],
    [
      'a failure retrying will not fix',
      () => new RunnerFailure('No key', 'infrastructure', false),
    ],
  ])("doesn't lose the work to %s", async (_, failure) => {
    reviewing = [() => Promise.reject(failure())];
    const { task: created } = await reviewedTask();

    await runOnce();

    expect(runtime.runs.filter((r) => r.review)).toHaveLength(1);
    expect(await reviewsOf(created.id)).toMatchObject([
      { outcome: 'not_reviewed', reason: failure().message },
    ]);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
  });

  it('stops a review that takes too long, and keeps the work', async () => {
    await moduleRef.close();
    await setUp({ runTimeoutMs: 3_000 });
    reviewing = [(_, input) => untilAborted(input.signal)];
    const { task: created } = await reviewedTask();

    await runOnce();

    expect(await reviewsOf(created.id)).toMatchObject([
      { outcome: 'not_reviewed', reason: expect.stringContaining('longer') },
    ]);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'awaiting_review',
    });
  });

  it('leaves results nobody approves unreviewed', async () => {
    const { task: created } = await reviewedTask({ artifactKinds: ['json'] });

    await runOnce();

    expect(runtime.runs.filter((r) => r.review)).toHaveLength(0);
    await expect(task(created.id)).resolves.toMatchObject({
      status: 'succeeded',
    });
  });

  it('reviews the new version after a person asked for changes', async () => {
    reviewing = [sendsBack, passes];
    const { task: created } = await reviewedTask();
    await runOnce();
    const draft = (
      await moduleRef
        .get(ArtifactsService)
        .list(organizationId, projectId, created.id, { limit: 50 })
    ).items.find((artifact) => artifact.status === 'draft')!;
    await actingAs(moduleRef.get(ReviewsService), owner()).decide(
      organizationId,
      projectId,
      created.id,
      draft.id,
      'changes_requested',
      [{ body: 'Shorter, please' }],
    );

    await runOnce();

    const last = runtime.runs.filter((r) => r.review).at(-1)!;
    expect(last.revisions[0].review?.comments[0].body).toBe('Shorter, please');
    expect(last.review!.earlier).toHaveLength(2);
    expect((await executions(created.id))[0].agentReviews).toHaveLength(1);
  });

  it('refuses a task that names itself, or no approval, for its review', async () => {
    const worker = await agent();
    const reviewer = await agent();
    const create = (agentId: string, artifactKinds: string[]) =>
      tasks.create(
        organizationId,
        projectId,
        {
          title: 'Write it',
          instructions: 'Well.',
          agentId: worker.agentId,
          serviceAccountId: SERVICE_ACCOUNT,
          review: { artifactKinds, agent: { agentId } },
        },
        `key-${++key}`,
      );
    await expect(create(worker.agentId, ['*'])).rejects.toThrow('its own work');
    await expect(create(reviewer.agentId, [])).rejects.toThrow(
      'review.artifactKinds',
    );
  });
});
