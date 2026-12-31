import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { ScheduleRunner, WorkflowRunner } from '@kairos/automations';
import { EventInbox, type DomainEvent } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const HOUR = 3_600_000;

const task = (title: string, next?: string, onFailure?: string) => ({
  type: 'task',
  task: { agentId: AGENT, title, instructions: `Do ${title}.` },
  ...(next ? { next } : {}),
  ...(onFailure ? { onFailure } : {}),
});

type Step = {
  id: string;
  key: string;
  type: string;
  status: string;
  parentStepRunId: string | null;
  branch: string | null;
  branches: { key: string; status: string }[] | null;
  taskId: string | null;
  result: Record<string, string | null> | null;
  wakeAt: string | null;
};

type Run = {
  id: string;
  status: string;
  currentStep: string | null;
  failure: { code: string; message: string; stepKey: string | null } | null;
  version: number;
  steps: Step[];
};

describe('Workflows: parallel steps (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let approver: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    approver = await asMember(app, orgId, ['member'], {
      sub: 'approver-1',
      projectRoles: { [projectId]: 'approver' },
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const project = () => `/v1/organizations/${orgId}/projects/${projectId}`;
  const workflows = () => `${project()}/workflows`;

  /** A published workflow, started once by a schedule; its ID and run. */
  const started = async (definition: object) => {
    const workflow = (
      await owner.post(workflows()).send({ name: 'Release' }).expect(201)
    ).body as { id: string };
    const version = (
      await owner
        .post(`${workflows()}/${workflow.id}/versions`)
        .send({ definition })
        .expect(201)
    ).body as { id: string };
    await owner
      .post(`${workflows()}/${workflow.id}/versions/${version.id}/publish`)
      .expect(200);
    const automation = (
      await owner
        .post(`${project()}/automations`)
        .send({
          name: 'Nightly',
          trigger: { type: 'schedule', cron: '0 2 * * *' },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            workflow: { workflowId: workflow.id },
          },
        })
        .expect(201)
    ).body as { nextFireAt: string };
    await app.get(ScheduleRunner).tick(new Date(automation.nextFireAt));
    const [run] = (
      await owner.get(`${workflows()}/${workflow.id}/runs`).expect(200)
    ).body.items as { id: string }[];
    return { workflowId: workflow.id, runId: run.id };
  };

  const read = async (workflowId: string, runId: string) =>
    (await owner.get(`${workflows()}/${workflowId}/runs/${runId}`).expect(200))
      .body as Run;

  const step = (run: Run, key: string) => {
    const found = run.steps.filter((entry) => entry.key === key).at(-1);
    if (!found) throw new Error(`No step run ${key}`);
    return found;
  };

  const deliver = (eventType: string, taskId: string, payload: object) =>
    app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: taskId,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: { taskId, ...payload },
    } satisfies DomainEvent);

  /** Hephaestus created the task a step asked for; its ID. */
  const created = async (stepRunId: string) => {
    const taskId = uuidv7();
    await deliver('task.created', taskId, {
      parentTaskId: null,
      topLevelTaskId: taskId,
      agentId: AGENT,
      agentVersionId: uuidv7(),
      serviceAccountId: SERVICE_ACCOUNT,
      requestedBy: 'kairos',
      idempotencyKey: stepRunId,
      status: 'queued',
      taskTemplateId: null,
      taskTemplateVersion: null,
      workContext: null,
    });
    return taskId;
  };

  const ended = (taskId: string, outcome: 'succeeded' | 'failed') =>
    deliver(`task.${outcome}`, taskId, {
      topLevelTaskId: taskId,
      agentId: AGENT,
      requestedBy: 'kairos',
      ...(outcome === 'failed'
        ? { failureReason: 'verification_failed' }
        : { primaryArtifactId: uuidv7(), artifactIds: [] }),
    });

  const commands = async (eventType: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          ['hephaestus.commands'],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    )
      .map((row) => row.message)
      .filter((command) => command.eventType === eventType);

  it('runs its branches at once and goes on when every one succeeded', async () => {
    const { workflowId, runId } = await started({
      start: 'both',
      steps: {
        both: {
          type: 'parallel',
          branches: ['review', 'soak'],
          next: 'ship',
        },
        review: task('review'),
        soak: { type: 'wait', duration: 'PT1H' },
        ship: task('ship {{steps.review.taskId}} ({{steps.both.branch}})'),
      },
    });
    let run = await read(workflowId, runId);
    expect(run).toMatchObject({ status: 'running', currentStep: 'both' });
    const both = step(run, 'both');
    expect(both).toMatchObject({
      type: 'parallel',
      status: 'waiting',
      parentStepRunId: null,
      branch: null,
      branches: [
        { key: 'review', status: 'running' },
        { key: 'soak', status: 'running' },
      ],
    });
    expect(step(run, 'review')).toMatchObject({
      status: 'running',
      parentStepRunId: both.id,
      branch: 'review',
    });
    expect(step(run, 'soak')).toMatchObject({
      status: 'waiting',
      parentStepRunId: both.id,
      branch: 'soak',
    });
    expect(await commands('task.create')).toHaveLength(1);

    // The review's task succeeds: its branch is done, the other waits on.
    const review = await created(step(run, 'review').id);
    await ended(review, 'succeeded');
    run = await read(workflowId, runId);
    expect(step(run, 'both')).toMatchObject({
      status: 'waiting',
      branches: [
        { key: 'review', status: 'succeeded' },
        { key: 'soak', status: 'running' },
      ],
    });
    expect(await commands('task.create')).toHaveLength(1);

    // The wait ends: the parallel step is joined and the run goes on.
    const wakeAt = new Date(step(run, 'soak').wakeAt!);
    expect(wakeAt.getTime()).toBeGreaterThan(Date.now() + HOUR - 60_000);
    expect(await app.get(WorkflowRunner).tick(wakeAt)).toBe(1);
    run = await read(workflowId, runId);
    expect(step(run, 'both')).toMatchObject({
      status: 'completed',
      result: { outcome: 'succeeded', branch: 'soak' },
      branches: [
        { key: 'review', status: 'succeeded' },
        { key: 'soak', status: 'succeeded' },
      ],
    });
    expect(run).toMatchObject({ status: 'running', currentStep: 'ship' });
    const ship = step(run, 'ship');
    expect(ship).toMatchObject({ parentStepRunId: null, branch: null });
    const [, shipCommand] = await commands('task.create');
    expect(shipCommand.payload.task).toMatchObject({
      title: `ship ${review} (soak)`,
    });
    await ended(await created(ship.id), 'succeeded');
    expect(await read(workflowId, runId)).toMatchObject({
      status: 'succeeded',
      currentStep: null,
    });
  });

  it('cancels the other branches when one fails, and fails the run with its failure', async () => {
    const { workflowId, runId } = await started({
      start: 'both',
      steps: {
        both: { type: 'parallel', branches: ['build', 'lint'] },
        build: task('build', 'deploy'),
        deploy: task('deploy'),
        lint: task('lint'),
      },
    });
    let run = await read(workflowId, runId);
    const build = await created(step(run, 'build').id);
    const lint = await created(step(run, 'lint').id);
    await ended(build, 'succeeded');
    run = await read(workflowId, runId);
    const deploy = await created(step(run, 'deploy').id);

    await ended(lint, 'failed');
    run = await read(workflowId, runId);
    expect(run).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'lint' },
    });
    expect(step(run, 'deploy').status).toBe('cancelled');
    expect(step(run, 'both')).toMatchObject({
      status: 'completed',
      result: { outcome: 'failed', branch: 'lint' },
      branches: [
        { key: 'build', status: 'cancelled' },
        { key: 'lint', status: 'failed' },
      ],
    });
    expect(
      (await commands('task.cancel')).map((command) => command.payload.taskId),
    ).toEqual([deploy]);
  });

  it('goes on with the first branch that succeeds, and stops the approval in the other', async () => {
    const { workflowId, runId } = await started({
      start: 'either',
      steps: {
        either: {
          type: 'parallel',
          branches: ['agent', 'person'],
          join: 'any',
          next: 'done',
          onFailure: 'stop',
        },
        agent: task('agent'),
        person: { type: 'approval', title: 'Do it by hand?' },
        done: { type: 'end', outcome: 'succeeded' },
        stop: { type: 'end', outcome: 'failed', message: 'Neither' },
      },
    });
    let run = await read(workflowId, runId);
    const person = step(run, 'person');
    expect(person.status).toBe('waiting');
    await ended(await created(step(run, 'agent').id), 'succeeded');
    run = await read(workflowId, runId);
    expect(run.status).toBe('succeeded');
    expect(step(run, 'person').status).toBe('cancelled');
    expect(step(run, 'either').result).toEqual({
      outcome: 'succeeded',
      branch: 'agent',
    });
    const refused = await approver
      .post(
        `${workflows()}/${workflowId}/runs/${runId}/steps/${person.id}/approve`,
      )
      .send({})
      .expect(409);
    expect(refused.body.code).toBe('WORKFLOW_STEP_NOT_WAITING');
  });

  it('takes onFailure once every branch failed, deciding approvals in branches', async () => {
    const { workflowId, runId } = await started({
      start: 'either',
      steps: {
        either: {
          type: 'parallel',
          branches: ['agent', 'person'],
          join: 'any',
          onFailure: 'stop',
        },
        agent: task('agent'),
        person: { type: 'approval', title: 'Do it by hand?' },
        stop: { type: 'end', outcome: 'failed', message: 'Neither' },
      },
    });
    let run = await read(workflowId, runId);
    await ended(await created(step(run, 'agent').id), 'failed');
    run = await read(workflowId, runId);
    expect(step(run, 'either').status).toBe('waiting');
    await approver
      .post(
        `${workflows()}/${workflowId}/runs/${runId}/steps/${step(run, 'person').id}/reject`,
      )
      .send({ comment: 'No' })
      .expect(200);
    run = await read(workflowId, runId);
    expect(step(run, 'either').result).toEqual({
      outcome: 'failed',
      branch: 'person',
    });
    expect(run).toMatchObject({
      status: 'failed',
      failure: { code: 'END', message: 'Neither', stepKey: 'stop' },
    });
  });

  it("doesn't start the other branches once one decided at once", async () => {
    const { workflowId, runId } = await started({
      start: 'either',
      steps: {
        either: {
          type: 'parallel',
          branches: ['skip', 'work'],
          join: 'any',
        },
        skip: { type: 'end', outcome: 'succeeded' },
        work: task('work'),
      },
    });
    const run = await read(workflowId, runId);
    expect(run.status).toBe('succeeded');
    expect(step(run, 'either').branches).toEqual([
      { key: 'skip', status: 'succeeded' },
      { key: 'work', status: 'cancelled' },
    ]);
    expect(run.steps.map((entry) => entry.key)).toEqual(['either', 'skip']);
    expect(await commands('task.create')).toEqual([]);
  });

  it('runs parallel steps in branches, and cancels every task of a cancelled run', async () => {
    const { workflowId, runId } = await started({
      start: 'outer',
      steps: {
        outer: { type: 'parallel', branches: ['inner', 'docs'] },
        inner: { type: 'parallel', branches: ['api', 'ui'] },
        api: task('api'),
        ui: task('ui'),
        docs: task('docs'),
      },
    });
    let run = await read(workflowId, runId);
    expect(step(run, 'inner')).toMatchObject({
      parentStepRunId: step(run, 'outer').id,
      branch: 'inner',
    });
    expect(step(run, 'api').parentStepRunId).toBe(step(run, 'inner').id);
    const tasks = [
      await created(step(run, 'api').id),
      await created(step(run, 'ui').id),
      await created(step(run, 'docs').id),
    ];
    await ended(tasks[0], 'succeeded');

    await owner
      .post(`${workflows()}/${workflowId}/runs/${runId}/cancel`)
      .set('If-Match', `"${(await read(workflowId, runId)).version}"`)
      .expect(200);
    run = await read(workflowId, runId);
    expect(run.status).toBe('cancelled');
    expect(
      Object.fromEntries(run.steps.map((entry) => [entry.key, entry.status])),
    ).toEqual({
      outer: 'cancelled',
      inner: 'cancelled',
      api: 'completed',
      ui: 'cancelled',
      docs: 'cancelled',
    });
    expect(step(run, 'inner').branches).toEqual([
      { key: 'api', status: 'succeeded' },
      { key: 'ui', status: 'cancelled' },
    ]);
    expect(
      (await commands('task.cancel'))
        .map((command) => command.payload.taskId)
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([tasks[1], tasks[2]].sort((a, b) => a.localeCompare(b)));
  });
});
