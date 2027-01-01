import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import type { NewArtifact } from '@hephaestus/artifacts';
import type { ApiTypes } from '@hephaestus/core';
import { ApprovalPolicies } from '@hephaestus/policies';
import {
  AgentRuntime,
  RUNNER_OPTIONS,
  SandboxProvisioner,
  TaskRunner,
  TaskTokens,
  type AgentRunInput,
} from '@hephaestus/runner';

import { publishedAgent, archiveAgent } from './agora.js';
import { createApp } from './app.js';
import { asMember, type Client } from './auth.js';
import type { FakePolis } from './fake-polis.js';
import { FakeApprovalPolicies } from './fake-policies.js';
import {
  FakeAgentRuntime,
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
} from './fake-runner.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const versionBody = {
  instructions: 'Plan and do.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: ['chat'],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
};

type PlanArtifact = Extract<NewArtifact, { kind: 'task_plan' }>;

function plan(
  entries: ApiTypes.TaskPlanEntry[],
  outcomeEntryKey: string | null = null,
): PlanArtifact {
  return {
    kind: 'task_plan',
    title: 'Plan',
    summary: 'Model first, then the API on it.',
    entries,
    outcomeEntryKey,
  };
}

const twoSteps = plan(
  [
    {
      key: 'model',
      title: 'Add the model',
      description: 'Add the invoice entity and its migration.',
    },
    {
      key: 'api',
      title: 'Add the API',
      description: 'Add the invoices API on the model.',
      dependsOn: ['model'],
    },
  ],
  'api',
);

describe('Task plans (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let runtime: FakeAgentRuntime;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let base: string;
  let agentId: string;
  /** What the top-level task's run submits; subtasks just finish. */
  let submitted: PlanArtifact | null;
  let rejections: string[];
  let failSubtask: string | null;

  beforeEach(async () => {
    runtime = new FakeAgentRuntime();
    ({ app, polis } = await createApp((builder) =>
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
    agentId = (await publishedAgent(app, orgId, versionBody)).agentId;
    submitted = twoSteps;
    rejections = [];
    failSubtask = null;
    runtime.behaviour = async (input: AgentRunInput) => {
      if (input.task.parentTaskId === null && submitted) {
        try {
          await input.artifacts.submit(submitted);
        } catch (error) {
          rejections.push((error as Error).message);
        }
        return { outcome: 'completed', summary: 'Planned.' };
      }
      if (input.task.title === failSubtask) {
        return { outcome: 'failed', error: 'Could not do it.' };
      }
      await input.artifacts.submit({
        kind: 'text',
        format: 'markdown',
        title: `${input.task.title}: done`,
        content: 'Done.',
        primary: true,
      });
      return { outcome: 'completed', summary: 'Done.' };
    };
  });

  afterEach(async () => {
    await app.close();
  });

  async function planningTask(
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    return (
      await owner
        .post(base)
        .set('idempotency-key', `plan-${Math.random()}`)
        .send({
          title: 'Add invoices',
          description: 'Customers need invoices.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
          ...extra,
        })
        .expect(201)
    ).body.id;
  }

  /** Runs rounds until nothing is left to claim. */
  async function runAll(): Promise<void> {
    const runner = app.get(TaskRunner);
    for (let round = 0; round < 12; round += 1) {
      await runner.tick();
      await runner.drain();
    }
  }

  async function task(id: string): Promise<ApiTypes.TaskResponse> {
    return (await owner.get(`${base}/${id}`).expect(200)).body;
  }

  async function subtasks(id: string): Promise<ApiTypes.TaskResponse[]> {
    return (await owner.get(`${base}?parentTaskId=${id}`).expect(200)).body
      .items;
  }

  it('makes a plan into subtasks, waits for them and succeeds with the outcome entry', async () => {
    const taskId = await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    const waiting = await task(taskId);
    expect(waiting.status).toBe('waiting');
    expect(waiting.plan).toEqual({
      artifactId: expect.any(String),
      outcomeEntryKey: 'api',
      revision: 0,
    });
    expect(waiting.planFailure).toBeNull();
    const children = await subtasks(taskId);
    expect(children).toHaveLength(2);
    const model = children.find((child) => child.title === 'Add the model')!;
    const api = children.find((child) => child.title === 'Add the API')!;
    expect(model).toMatchObject({
      status: 'queued',
      agentId,
      serviceAccountId: SERVICE_ACCOUNT,
      requestedBy: 'hephaestus',
      topLevelTaskId: taskId,
      origin: {
        kind: 'task-plan',
        planArtifactId: waiting.plan!.artifactId,
        entryKey: 'model',
      },
    });
    expect(api).toMatchObject({ status: 'blocked', dependsOn: [model.id] });

    const [artifact] = (
      await owner.get(`${base}/${taskId}/artifacts`).expect(200)
    ).body.items;
    expect(artifact).toMatchObject({
      id: waiting.plan!.artifactId,
      kind: 'task_plan',
      status: 'final',
      primary: true,
      outcomeEntryKey: 'api',
      entries: [{ key: 'model' }, { key: 'api', dependsOn: ['model'] }],
    });

    await runAll();
    const done = await task(taskId);
    const finishedApi = await task(api.id);
    expect(finishedApi.status).toBe('succeeded');
    expect(done).toMatchObject({
      status: 'succeeded',
      primaryArtifactId: finishedApi.primaryArtifactId,
    });
  });

  it('keeps the plan as the outcome when it names no entry', async () => {
    submitted = plan(twoSteps.entries);
    const taskId = await planningTask();
    await runAll();
    const done = await task(taskId);
    expect(done).toMatchObject({
      status: 'succeeded',
      primaryArtifactId: done.plan!.artifactId,
    });
  });

  it('sends a failed subtask back to the planning agent, which revises the plan', async () => {
    failSubtask = 'Add the model';
    const told: NonNullable<AgentRunInput['planFailure']>[] = [];
    const onTask: ApiTypes.TaskResponse['planFailure'][] = [];
    const behaviour = runtime.behaviour;
    runtime.behaviour = async (input) => {
      if (input.task.parentTaskId === null && input.planFailure) {
        told.push(input.planFailure);
        onTask.push(input.task.planFailure);
        submitted = plan([
          {
            key: 'model-small',
            title: 'Add the model, smaller',
            description: 'Only the entity, no migration yet.',
          },
        ]);
      }
      return behaviour(input);
    };
    const taskId = await planningTask();
    // Plans; the model fails and the API is cancelled; the plan is revised.
    await runAll();

    expect(told).toHaveLength(1);
    const [failure] = told;
    const children = await subtasks(taskId);
    expect(onTask).toEqual([
      {
        failedTaskId: children.find((child) => child.title === 'Add the model')!
          .id,
        failureReason: 'agent_failed',
        planArtifactId: expect.any(String),
        revision: 1,
      },
    ]);
    expect(failure).toMatchObject({
      revision: 1,
      maxRevisions: 2,
      failed: {
        entryKey: 'model',
        title: 'Add the model',
        status: 'failed',
        failureReason: 'agent_failed',
        error: 'Could not do it.',
      },
    });
    expect(
      failure.subtasks.map((subtask) => [subtask.entryKey, subtask.status]),
    ).toEqual([
      ['model', 'failed'],
      ['api', 'cancelled'],
    ]);

    const done = await task(taskId);
    expect(done).toMatchObject({
      status: 'succeeded',
      plan: { revision: 1 },
      planFailure: null,
    });
    const statuses = children.map((child) => [child.title, child.status]);
    expect(statuses).toHaveLength(3);
    expect(statuses).toEqual(
      expect.arrayContaining([
        ['Add the API', 'cancelled'],
        ['Add the model', 'failed'],
        ['Add the model, smaller', 'succeeded'],
      ]),
    );
  });

  it('makes a group wait for its parts, which wait for what the group waits for', async () => {
    submitted = {
      ...plan(
        [
          { key: 'design', title: 'Design it', description: 'The schema.' },
          {
            key: 'backend',
            title: 'Backend',
            description: 'The server side.',
            dependsOn: ['design'],
          },
          {
            key: 'model',
            title: 'Add the model',
            description: 'The entity.',
            parentKey: 'backend',
          },
          {
            key: 'api',
            title: 'Add the API',
            description: 'The routes.',
            parentKey: 'backend',
            dependsOn: ['model'],
            milestoneKey: 'served',
          },
        ],
        'backend',
      ),
      milestones: [{ key: 'served', title: 'Served' }],
    };
    const taskId = await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    expect(rejections).toEqual([]);
    const children = await subtasks(taskId);
    expect(children.map((child) => child.title).sort()).toEqual([
      'Backend',
      'Design it',
    ]);
    const design = children.find((child) => child.title === 'Design it')!;
    const backend = children.find((child) => child.title === 'Backend')!;
    expect(backend).toMatchObject({ status: 'waiting', dependsOn: [] });
    const parts = await subtasks(backend.id);
    const model = parts.find((part) => part.title === 'Add the model')!;
    const api = parts.find((part) => part.title === 'Add the API')!;
    expect(model).toMatchObject({ status: 'blocked', dependsOn: [design.id] });
    expect(api.status).toBe('blocked');
    expect(new Set(api.dependsOn)).toEqual(new Set([model.id, design.id]));
    const [artifact] = (
      await owner.get(`${base}/${taskId}/artifacts`).expect(200)
    ).body.items;
    expect(artifact.milestones).toEqual([{ key: 'served', title: 'Served' }]);

    await runAll();
    const finishedBackend = await task(backend.id);
    expect(finishedBackend.status).toBe('succeeded');
    expect(await task(taskId)).toMatchObject({
      status: 'succeeded',
      primaryArtifactId: finishedBackend.primaryArtifactId,
    });
  });

  it('tells the planner which part of a group failed, and what it left', async () => {
    submitted = plan([
      { key: 'backend', title: 'Backend', description: 'The server side.' },
      {
        key: 'model',
        title: 'Add the model',
        description: 'The entity.',
        parentKey: 'backend',
      },
    ]);
    const told: NonNullable<AgentRunInput['planFailure']>[] = [];
    runtime.behaviour = async (input: AgentRunInput) => {
      if (input.task.parentTaskId === null) {
        if (input.planFailure) {
          told.push(input.planFailure);
          return { outcome: 'completed', summary: 'Giving up.' };
        }
        await input.artifacts.submit(submitted!);
        return { outcome: 'completed', summary: 'Planned.' };
      }
      await input.artifacts.submit({
        kind: 'text',
        format: 'markdown',
        title: 'Notes',
        content: 'Half the entity.',
      });
      return { outcome: 'failed', error: 'Could not do it.' };
    };
    const taskId = await planningTask();
    await runAll();

    expect(told).toHaveLength(1);
    expect(told[0].failed).toMatchObject({
      entryKey: 'model',
      groupKey: 'backend',
      error: 'Could not do it.',
      partialArtifacts: [
        { kind: 'text', title: 'Notes', excerpt: 'Half the entity.' },
      ],
    });
    expect(
      told[0].subtasks.map((subtask) => [subtask.entryKey, subtask.groupKey]),
    ).toEqual([
      ['backend', null],
      ['model', 'backend'],
    ]);
    expect((await task(taskId)).status).toBe('failed');
  });

  it('fails the task when the agent gives up instead of revising', async () => {
    failSubtask = 'Add the model';
    const behaviour = runtime.behaviour;
    runtime.behaviour = async (input) => {
      if (input.task.parentTaskId === null && input.planFailure) {
        return { outcome: 'completed', summary: 'This cannot be done.' };
      }
      return behaviour(input);
    };
    const taskId = await planningTask();
    await runAll();
    expect(await task(taskId)).toMatchObject({
      status: 'failed',
      failureReason: 'subtask_failed',
    });
    expect(
      (await subtasks(taskId)).map((child) => child.status).sort(),
    ).toEqual(['cancelled', 'failed']);
  });

  it('fails the task once the plan has been revised as often as allowed', async () => {
    failSubtask = 'Add the model';
    const taskId = await planningTask();
    await runAll();
    expect(await task(taskId)).toMatchObject({
      status: 'failed',
      failureReason: 'subtask_failed',
      plan: { revision: 2 },
    });
    const children = await subtasks(taskId);
    expect(children).toHaveLength(6);
    expect(children.filter((child) => child.status === 'failed')).toHaveLength(
      3,
    );
  });

  it('fails the task when someone cancels one of its subtasks', async () => {
    const taskId = await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const api = (await subtasks(taskId)).find(
      (child) => child.title === 'Add the API',
    )!;
    await owner.post(`${base}/${api.id}/cancel`).send({}).expect(200);
    expect(await task(taskId)).toMatchObject({
      status: 'failed',
      failureReason: 'subtask_failed',
      planFailure: null,
    });
  });

  it('plans afresh on a retry, waiting only for the new subtasks', async () => {
    failSubtask = 'Add the model';
    const taskId = await planningTask();
    await runAll();
    expect((await task(taskId)).status).toBe('failed');

    failSubtask = null;
    await owner.post(`${base}/${taskId}/retry`).send({}).expect(200);
    await runAll();
    const done = await task(taskId);
    expect(done).toMatchObject({ status: 'succeeded', plan: { revision: 0 } });
    expect(await subtasks(taskId)).toHaveLength(8);
  });

  it('makes an approved plan into subtasks only once it is approved', async () => {
    const taskId = await planningTask({
      review: { artifactKinds: ['task_plan'] },
    });
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    expect((await task(taskId)).status).toBe('awaiting_review');
    expect(await subtasks(taskId)).toHaveLength(0);

    const [draft] = (await owner.get(`${base}/${taskId}/artifacts`).expect(200))
      .body.items;
    await owner
      .post(`${base}/${taskId}/artifacts/${draft.id}/approve`)
      .send({})
      .expect(200);
    expect((await task(taskId)).status).toBe('waiting');
    const children = await subtasks(taskId);
    expect(children).toHaveLength(2);
    // Subtasks keep the planning task's review settings.
    expect(children[0].review).toEqual({
      artifactKinds: ['task_plan'],
      agent: null,
    });

    await runAll();
    expect((await task(taskId)).status).toBe('succeeded');
  });

  it('refuses a plan with problems, telling the agent each one', async () => {
    submitted = plan(
      [
        { key: 'a', title: 'A', description: 'A.', dependsOn: ['b'] },
        { key: 'a', title: 'A again', description: 'A.', dependsOn: ['zz'] },
        {
          key: 'pr',
          title: 'PR',
          description: 'Open it.',
          deliverables: [
            { key: 'pr', kind: 'pull_request', description: 'The change.' },
          ],
        },
      ],
      'nope',
    );
    const taskId = await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();

    expect(rejections).toHaveLength(1);
    const [message] = rejections;
    expect(message).toContain('The key a is used twice.');
    expect(message).toContain("a depends on zz, which isn't an entry");
    expect(message).toContain("The outcome entry nope isn't an entry");
    expect(message).toContain('pr:');
    // The run's answer is its outcome instead; nothing was planned.
    expect((await task(taskId)).status).toBe('succeeded');
    expect(await subtasks(taskId)).toHaveLength(0);
  });

  describe("entries taking on the planning task's requirements (satisfies)", () => {
    const brief = {
      requirements: [
        { key: 'login', description: 'People sign in.' },
        { key: 'logout', description: 'People sign out.' },
      ],
      constraints: [{ key: 'no-deps', description: 'No new dependencies.' }],
      acceptanceCriteria: [
        {
          key: 'login-reviewed',
          description: 'Someone tried signing in.',
          requirementKey: 'login',
          check: { type: 'manual' },
        },
      ],
    };

    it('gives each subtask the requirements, constraints and criteria it takes on', async () => {
      submitted = plan([
        {
          key: 'in',
          title: 'Sign in',
          description: 'Add signing in.',
          satisfies: ['login', 'no-deps'],
        },
        {
          key: 'out',
          title: 'Sign out',
          description: 'Add signing out.',
          requirements: [{ key: 'button', description: 'A button.' }],
          satisfies: ['logout'],
        },
      ]);
      const taskId = await planningTask(brief);
      const runner = app.get(TaskRunner);
      await runner.tick();
      await runner.drain();

      expect((await task(taskId)).status).toBe('waiting');
      const children = await subtasks(taskId);
      const signIn = children.find((child) => child.title === 'Sign in')!;
      const signOut = children.find((child) => child.title === 'Sign out')!;
      expect(signIn).toMatchObject({
        requirements: [{ key: 'login', description: 'People sign in.' }],
        constraints: [{ key: 'no-deps', description: 'No new dependencies.' }],
        acceptanceCriteria: [
          expect.objectContaining({
            key: 'login-reviewed',
            requirementKey: 'login',
            source: 'task',
          }),
        ],
      });
      expect(signOut).toMatchObject({
        requirements: [
          { key: 'button', description: 'A button.' },
          { key: 'logout', description: 'People sign out.' },
        ],
        constraints: [],
        acceptanceCriteria: [],
      });
    });

    it('refuses a plan that leaves a requirement to no one', async () => {
      submitted = plan([
        {
          key: 'in',
          title: 'Sign in',
          description: 'Add signing in.',
          satisfies: ['login', 'gone'],
        },
      ]);
      const taskId = await planningTask(brief);
      const runner = app.get(TaskRunner);
      await runner.tick();
      await runner.drain();

      expect(rejections).toHaveLength(1);
      expect(rejections[0]).toContain(
        "in satisfies gone, which isn't one of your task's requirements or constraints",
      );
      expect(rejections[0]).toContain('No entry satisfies logout');
      expect(await subtasks(taskId)).toHaveLength(0);
    });
  });

  it('refuses another agent that cannot run, and a dependency cycle', async () => {
    const other = (await publishedAgent(app, orgId, versionBody)).agentId;
    await archiveAgent(app, orgId, other, 3);
    submitted = plan([
      { key: 'a', title: 'A', description: 'A.', dependsOn: ['b'] },
      {
        key: 'b',
        title: 'B',
        description: 'B.',
        dependsOn: ['a'],
        agentId: other,
      },
    ]);
    await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    expect(rejections[0]).toContain(`The agent ${other} can't run tasks`);
    expect(rejections[0]).toContain('in a cycle: a → b → a');
  });

  it("fails the task when a plan's agent was archived before it became subtasks", async () => {
    const other = (await publishedAgent(app, orgId, versionBody)).agentId;
    submitted = plan([
      { key: 'a', title: 'A', description: 'A.', agentId: other },
    ]);
    const taskId = await planningTask({
      review: { artifactKinds: ['task_plan'] },
    });
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    await archiveAgent(app, orgId, other, 3);
    const [draft] = (await owner.get(`${base}/${taskId}/artifacts`).expect(200))
      .body.items;
    await owner
      .post(`${base}/${taskId}/artifacts/${draft.id}/approve`)
      .send({})
      .expect(200);
    expect(await task(taskId)).toMatchObject({
      status: 'failed',
      failureReason: 'agent_failed',
    });
    expect(await subtasks(taskId)).toHaveLength(0);
  });

  it('refuses a plan in a tree too deep', async () => {
    // Every task plans; the third level can't.
    submitted = plan([{ key: 'next', title: 'Next', description: 'Go on.' }]);
    runtime.behaviour = async (input) => {
      try {
        await input.artifacts.submit(submitted!);
      } catch (error) {
        rejections.push((error as Error).message);
      }
      return { outcome: 'completed', summary: 'Done.' };
    };
    const taskId = await planningTask();
    await runAll();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toContain('3 levels below its top-level task');
    expect((await task(taskId)).status).toBe('succeeded');
  });

  it('lets a project member see the plan on the task', async () => {
    const taskId = await planningTask();
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
    const viewer = await asMember(app, orgId, ['member'], {
      [projectId]: 'viewer',
    });
    const seen = (await viewer.get(`${base}/${taskId}`).expect(200)).body;
    expect(seen.plan).not.toBeNull();
  });

  it('gives an entry the artifacts of entries it waits for (docs/tasks.md, Inputs from dependencies)', async () => {
    submitted = plan(
      [
        twoSteps.entries[0]!,
        { ...twoSteps.entries[1]!, inputs: [{ entryKey: 'model' }] },
      ],
      'api',
    );
    const taskId = await planningTask();
    await runAll();
    expect((await task(taskId)).status).toBe('succeeded');
    const children = await subtasks(taskId);
    const model = children.find((child) => child.title === 'Add the model')!;
    const api = children.find((child) => child.title === 'Add the API')!;
    expect(api.inputArtifacts).toEqual([{ taskId: model.id }]);
    const apiRun = runtime.runs.find((run) => run.task.id === api.id)!;
    expect(apiRun.inputArtifacts).toEqual([
      expect.objectContaining({
        artifactId: model.primaryArtifactId,
        taskId: model.id,
        kind: 'text',
        title: 'Add the model: done',
        text: 'Done.',
        path: null,
      }),
    ]);
  });

  it("refuses a plan whose entry takes an input from one it doesn't wait for", async () => {
    submitted = plan([
      twoSteps.entries[0]!,
      {
        key: 'docs',
        title: 'Write docs',
        description: 'Document the model.',
        inputs: [{ entryKey: 'model' }],
      },
    ]);
    const taskId = await planningTask();
    await runAll();
    expect(rejections.join('\n')).toContain(
      "docs takes an input from model without waiting for it: add it to docs's dependsOn.",
    );
    expect(await subtasks(taskId)).toHaveLength(0);
  });

  it('takes input artifacts on tasks written by hand: from a dependency, or by ID', async () => {
    submitted = null;
    const first = await planningTask({ title: 'Research' });
    await runAll();
    const research = await task(first);
    expect(research.status).toBe('succeeded');

    // A top-level task depends on nothing, so it can't name a task.
    const refused = await owner
      .post(base)
      .set('idempotency-key', 'input-by-task')
      .send({
        title: 'Write it up',
        description: 'From the research.',
        agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        inputArtifacts: [{ taskId: first }],
      })
      .expect(409);
    expect(refused.body.code).toBe('TASK_FIELDS_INVALID');

    const byId = await planningTask({
      title: 'Write it up',
      inputArtifacts: [
        { artifactId: research.primaryArtifactId },
        { artifactId: research.primaryArtifactId },
      ],
    });
    expect((await task(byId)).inputArtifacts).toEqual([
      { artifactId: research.primaryArtifactId },
    ]);
    await runAll();
    expect((await task(byId)).status).toBe('succeeded');
    const run = runtime.runs.find((r) => r.task.id === byId)!;
    expect(run.inputArtifacts).toEqual([
      expect.objectContaining({
        artifactId: research.primaryArtifactId,
        text: 'Done.',
      }),
    ]);

    // An artifact that isn't final (or is unknown) fails without retrying.
    const unknown = await planningTask({
      title: 'Write it up again',
      inputArtifacts: [{ artifactId: '0193a1b2-c3d4-7e5f-8a9b-0000000000ff' }],
    });
    await runAll();
    const failed = await task(unknown);
    expect(failed).toMatchObject({
      status: 'failed',
      failureReason: 'infrastructure',
      attempt: 1,
    });
  });

  describe('predefined plans (docs/tasks.md, Predefined plans)', () => {
    function planned(
      extra: Record<string, unknown> = {},
      planExtra: Record<string, unknown> = {},
    ) {
      return owner
        .post(`/v1/organizations/${orgId}/projects/${projectId}/planned-tasks`)
        .set('idempotency-key', `planned-${Math.random()}`)
        .send({
          task: {
            title: 'Add invoices',
            description: 'Customers need invoices.',
            agentId,
            serviceAccountId: SERVICE_ACCOUNT,
            ...extra,
          },
          plan: {
            summary: 'Model first, then the API on it.',
            entries: twoSteps.entries,
            outcomeEntryKey: 'api',
            ...planExtra,
          },
        });
    }

    it('makes the given plan into subtasks at once; the task never runs and succeeds with them', async () => {
      const created = (await planned().expect(201)).body;
      expect(created).toMatchObject({
        status: 'waiting',
        plan: {
          artifactId: expect.any(String),
          outcomeEntryKey: 'api',
          revision: 0,
          predefined: true,
        },
      });
      const children = await subtasks(created.id);
      expect(children.map((child) => child.title).sort()).toEqual([
        'Add the API',
        'Add the model',
      ]);
      expect(children[0].origin).toMatchObject({
        kind: 'task-plan',
        planArtifactId: created.plan.artifactId,
      });
      const [artifact] = (
        await owner.get(`${base}/${created.id}/artifacts`).expect(200)
      ).body.items;
      expect(artifact).toMatchObject({
        id: created.plan.artifactId,
        kind: 'task_plan',
        status: 'final',
        primary: true,
        executionId: null,
      });

      const ran: string[] = [];
      const behaviour = runtime.behaviour;
      runtime.behaviour = async (input) => {
        ran.push(input.task.title);
        return behaviour(input);
      };
      await runAll();
      expect(ran.sort()).toEqual(['Add the API', 'Add the model']);
      const api = (await subtasks(created.id)).find(
        (child) => child.title === 'Add the API',
      )!;
      expect(await task(created.id)).toMatchObject({
        status: 'succeeded',
        primaryArtifactId: api.primaryArtifactId,
      });
      expect(
        (await owner.get(`${base}/${created.id}/executions`).expect(200)).body
          .items,
      ).toEqual([]);
    });

    it('returns the same task for the same key', async () => {
      const key = `planned-${Math.random()}`;
      const body = {
        task: {
          title: 'Add invoices',
          description: 'Customers need invoices.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
        },
        plan: { summary: 'Both.', entries: twoSteps.entries },
      };
      const url = `/v1/organizations/${orgId}/projects/${projectId}/planned-tasks`;
      const first = (
        await owner.post(url).set('idempotency-key', key).send(body).expect(201)
      ).body;
      const again = (
        await owner.post(url).set('idempotency-key', key).send(body).expect(200)
      ).body;
      expect(again.id).toBe(first.id);
      expect(await subtasks(first.id)).toHaveLength(2);
    });

    it('fails when a subtask fails, with no agent revising it, and refuses a retry', async () => {
      failSubtask = 'Add the model';
      const created = (await planned().expect(201)).body;
      await runAll();
      expect(await task(created.id)).toMatchObject({
        status: 'failed',
        failureReason: 'subtask_failed',
        planFailure: null,
      });
      const refused = await owner
        .post(`${base}/${created.id}/retry`)
        .send({})
        .expect(409);
      expect(refused.body.code).toBe('TASK_PLAN_INVALID');
    });

    it('splits its requirements with satisfies, with their criteria', async () => {
      const created = (
        await planned(
          {
            requirements: [{ key: 'REQ-1', description: 'Invoices exist.' }],
            acceptanceCriteria: [
              {
                key: 'REQ-1.1',
                description: 'An invoice can be read.',
                requirementKey: 'REQ-1',
                check: { type: 'manual' },
              },
            ],
          },
          {
            entries: [
              { ...twoSteps.entries[0] },
              { ...twoSteps.entries[1], satisfies: ['REQ-1'] },
            ],
          },
        ).expect(201)
      ).body;
      const api = (await subtasks(created.id)).find(
        (child) => child.title === 'Add the API',
      )!;
      expect(api.requirements).toEqual([
        { key: 'REQ-1', description: 'Invoices exist.' },
      ]);
      expect(api.acceptanceCriteria).toEqual([
        expect.objectContaining({ key: 'REQ-1.1', requirementKey: 'REQ-1' }),
      ]);
    });

    it('refuses a plan that can’t be made, and leaves nothing behind', async () => {
      const bad = await planned(
        {},
        {
          entries: [
            { ...twoSteps.entries[0] },
            { ...twoSteps.entries[1], dependsOn: ['nothing'] },
          ],
        },
      ).expect(409);
      expect(bad.body.code).toBe('TASK_PLAN_INVALID');
      const unchecked = await planned({
        acceptanceCriteria: [
          {
            key: 'tests',
            description: 'Tests pass.',
            check: { type: 'manual' },
          },
        ],
      }).expect(409);
      expect(unchecked.body.detail).toContain('tests');
      const sub = await planned({ deliverables: [], dependsOn: [] }, {}).expect(
        201,
      );
      expect(sub.body.status).toBe('waiting');
      expect((await owner.get(base).expect(200)).body.items).toHaveLength(3);
    });
  });
});
