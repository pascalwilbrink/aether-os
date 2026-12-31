import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { ScheduleRunner, WorkflowRunner } from '@kairos/automations';
import { EventInbox, type DomainEvent } from '@kairos/core';

import type { WorkItem } from '@kairos/automations';

import { asMember, createApp, type Client } from './app.js';
import type { FakeAutomationAccounts } from './fake-automation-accounts.js';
import type { FakeErgon } from './fake-ergon.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const FIX_AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a5';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a4';
const DEPARTMENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000d1';
const HOUR = 3_600_000;

/**
 * Triage, then: a failure waits an hour and tries again; a success asks a
 * person, who approves the fix or stops it.
 */
const DEFINITION = {
  start: 'triage',
  steps: {
    triage: {
      type: 'task',
      task: {
        agentId: AGENT,
        title: 'Triage for {{trigger.schedule.date}}',
        instructions: 'Run {{run.id}} of workflow {{workflow.id}}.',
      },
      next: 'check',
      onFailure: 'check',
    },
    check: {
      type: 'branch',
      cases: [
        {
          when: { field: 'steps.triage.outcome', equals: 'succeeded' },
          next: 'review',
        },
      ],
      otherwise: 'later',
    },
    later: { type: 'wait', duration: 'PT1H', next: 'triage' },
    review: {
      type: 'approval',
      title: 'Fix what {{steps.triage.taskId}} found?',
      timeout: 'P1D',
      next: 'fix',
      onRejected: 'stopped',
    },
    fix: {
      type: 'task',
      task: {
        agentId: FIX_AGENT,
        title: 'Fix it',
        instructions:
          'Triage left {{steps.triage.primaryArtifactId}}; {{steps.review.decidedBy}} said: {{steps.review.comment}}',
      },
    },
    stopped: { type: 'end', outcome: 'failed', message: 'Not fixed.' },
  },
};

type Step = {
  id: string;
  key: string;
  type: string;
  status: string;
  taskId: string | null;
  result: Record<string, string | null> | null;
  wakeAt: string | null;
};

type Run = {
  id: string;
  status: string;
  currentStep: string | null;
  automationId: string | null;
  automationRunId: string | null;
  startedBy: string | null;
  workItemId: string | null;
  failure: { code: string; stepKey: string | null } | null;
  version: number;
  steps: Step[];
};

describe('Workflows (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let ergon: FakeErgon;
  let accounts: FakeAutomationAccounts;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let approver: Client;

  beforeEach(async () => {
    ({ app, polis, ergon, accounts } = await createApp());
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

  const publishedWorkflow = async (definition: object = DEFINITION) => {
    const workflow = (
      await owner.post(workflows()).send({ name: 'Nightly triage' }).expect(201)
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
    return { workflowId: workflow.id, versionId: version.id };
  };

  const automation = (workflowId: string) =>
    owner.post(`${project()}/automations`).send({
      name: 'Nightly',
      trigger: { type: 'schedule', cron: '0 2 * * *' },
      action: { serviceAccountId: SERVICE_ACCOUNT, workflow: { workflowId } },
    });

  /** A published workflow, started once by a schedule; its run. */
  const started = async (definition: object = DEFINITION) => {
    const { workflowId } = await publishedWorkflow(definition);
    const created = (await automation(workflowId).expect(201)).body as {
      id: string;
      nextFireAt: string;
    };
    expect(
      await app.get(ScheduleRunner).tick(new Date(created.nextFireAt)),
    ).toBe(1);
    const runs = (
      await owner.get(`${workflows()}/${workflowId}/runs`).expect(200)
    ).body.items as { id: string }[];
    expect(runs).toHaveLength(1);
    return {
      workflowId,
      automationId: created.id,
      scheduledFor: created.nextFireAt,
      run: await read(workflowId, runs[0].id),
    };
  };

  const read = async (workflowId: string, runId: string) =>
    (await owner.get(`${workflows()}/${workflowId}/runs/${runId}`).expect(200))
      .body as Run;

  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('hephaestus', event);

  const hephaestusEvent = (
    eventType: string,
    taskId: string,
    payload: Record<string, unknown>,
  ): DomainEvent => ({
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
  });

  /** Hephaestus created the task a step asked for; its ID. */
  const created = async (stepRunId: string, taskId = uuidv7()) => {
    await deliver(
      hephaestusEvent('task.created', taskId, {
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
      }),
    );
    return taskId;
  };

  const ended = (
    taskId: string,
    outcome: 'succeeded' | 'failed',
    extra: Record<string, unknown> = {},
  ) =>
    deliver(
      hephaestusEvent(`task.${outcome}`, taskId, {
        topLevelTaskId: taskId,
        agentId: AGENT,
        requestedBy: 'kairos',
        ...(outcome === 'failed'
          ? { failureReason: 'verification_failed' }
          : { primaryArtifactId: uuidv7(), artifactIds: [] }),
        ...extra,
      }),
    );

  const outbox = async (exchange: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          [exchange],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    ).map((row) => row.message);

  const commands = async (eventType: string) =>
    (await outbox('hephaestus.commands')).filter(
      (command) => command.eventType === eventType,
    );

  const current = (run: Run) => run.steps[run.steps.length - 1];

  const kairosEvents = async (eventType: string) =>
    (await outbox('kairos.events')).filter(
      (event) => event.eventType === eventType,
    );

  it('keeps versions: drafts change, one is published at a time', async () => {
    const workflow = (
      await owner.post(workflows()).send({ name: 'Triage' }).expect(201)
    ).body as { id: string };
    const versions = `${workflows()}/${workflow.id}/versions`;

    const invalid = await owner
      .post(versions)
      .send({
        definition: {
          start: 'a',
          steps: { a: { type: 'wait', duration: 'PT1M', next: 'nope' } },
        },
      })
      .expect(400);
    expect(JSON.stringify(invalid.body)).toContain('/definition/steps/a/next');

    const first = (
      await owner.post(versions).send({ definition: DEFINITION }).expect(201)
    ).body as { id: string; number: number; status: string; version: number };
    expect(first).toMatchObject({ number: 1, status: 'draft' });
    const changed = (
      await owner
        .put(`${versions}/${first.id}`)
        .set('If-Match', `"${first.version}"`)
        .send({
          definition: {
            ...DEFINITION,
            steps: {
              ...DEFINITION.steps,
              later: { type: 'wait', duration: 'PT2H', next: 'triage' },
            },
          },
        })
        .expect(200)
    ).body as { version: number; definition: typeof DEFINITION };
    expect(changed.definition.steps.later).toMatchObject({ duration: 'PT2H' });
    await owner.post(`${versions}/${first.id}/publish`).expect(200);
    const refused = await owner
      .put(`${versions}/${first.id}`)
      .send({ definition: DEFINITION })
      .expect(409);
    expect(refused.body.code).toBe('WORKFLOW_VERSION_NOT_DRAFT');

    const second = (
      await owner.post(versions).send({ definition: DEFINITION }).expect(201)
    ).body as { id: string; number: number };
    expect(second.number).toBe(2);
    await owner.post(`${versions}/${second.id}/publish`).expect(200);
    const listed = (await owner.get(versions).expect(200)).body.items as {
      id: string;
      status: string;
    }[];
    expect(
      Object.fromEntries(listed.map((version) => [version.id, version.status])),
    ).toEqual({ [first.id]: 'deprecated', [second.id]: 'published' });
    expect(
      (await owner.get(`${workflows()}/${workflow.id}`).expect(200)).body,
    ).toMatchObject({ publishedVersionId: second.id, latestVersion: 2 });
  });

  it('checks the workflow when saving, and again when firing', async () => {
    const unknown = await automation(uuidv7()).expect(400);
    expect(JSON.stringify(unknown.body)).toContain(
      '/action/workflow/workflowId',
    );
    const { workflowId } = await publishedWorkflow();
    await owner.post(`${workflows()}/${workflowId}/archive`).expect(200);
    await automation(workflowId).expect(400);

    // Not published yet is fine to save; firing then rejects the run.
    const workflow = (
      await owner.post(workflows()).send({ name: 'Unpublished' }).expect(201)
    ).body as { id: string };
    const saved = (await automation(workflow.id).expect(201)).body as {
      id: string;
      nextFireAt: string;
    };
    expect(await app.get(ScheduleRunner).tick(new Date(saved.nextFireAt))).toBe(
      1,
    );
    const [rejected] = (
      await owner.get(`${project()}/automations/${saved.id}/runs`).expect(200)
    ).body.items as Record<string, unknown>[];
    expect(rejected).toMatchObject({
      status: 'rejected',
      workflowRunId: null,
      rejection: { code: 'WORKFLOW_NOT_PUBLISHED' },
    });
    expect(await commands('task.create')).toEqual([]);
  });

  it('runs tasks, waits, branches and approvals to the end', async () => {
    const { workflowId, automationId, scheduledFor, run } = await started();
    expect(run).toMatchObject({ status: 'running', currentStep: 'triage' });
    const [automationRun] = (
      await owner
        .get(`${project()}/automations/${automationId}/runs`)
        .expect(200)
    ).body.items as { id: string; status: string; workflowRunId: string }[];
    expect(automationRun).toMatchObject({
      id: run.automationRunId,
      status: 'created',
      workflowRunId: run.id,
    });

    // The first task step: its ID is Hephaestus's idempotency key.
    let triage = current(run);
    const [first] = await commands('task.create');
    expect(first).toMatchObject({
      eventId: triage.id,
      payload: {
        automationId,
        task: {
          agentId: AGENT,
          title: `Triage for ${scheduledFor.slice(0, 10)}`,
          description: `Run ${run.id} of workflow ${workflowId}.`,
          serviceAccountId: SERVICE_ACCOUNT,
        },
      },
    });
    expect(
      (await outbox('kairos.events')).map((event) => event.eventType),
    ).toContain('workflow-run.started');

    // It fails: the branch sends the run to wait an hour.
    let taskId = await created(triage.id);
    await ended(taskId, 'failed');
    let now = await read(workflowId, run.id);
    expect(now.steps.map((step) => [step.key, step.status])).toEqual([
      ['triage', 'completed'],
      ['check', 'completed'],
      ['later', 'waiting'],
    ]);
    expect(now.steps[0].result).toMatchObject({
      outcome: 'failed',
      taskId,
      failureReason: 'verification_failed',
    });
    expect(now.steps[1].result).toEqual({ outcome: 'otherwise' });
    const wakeAt = new Date(current(now).wakeAt!);
    expect(wakeAt.getTime()).toBeGreaterThan(Date.now() + HOUR - 60_000);

    const runner = app.get(WorkflowRunner);
    expect(await runner.tick(new Date(wakeAt.getTime() - 1000))).toBe(0);
    expect(await runner.tick(wakeAt)).toBe(1);
    expect(await runner.tick(wakeAt)).toBe(0);

    // Triage again; it succeeds and a person is asked.
    now = await read(workflowId, run.id);
    triage = current(now);
    expect(triage).toMatchObject({ key: 'triage', status: 'running' });
    expect(await commands('task.create')).toHaveLength(2);
    taskId = await created(triage.id);
    await ended(taskId, 'succeeded');
    now = await read(workflowId, run.id);
    const review = current(now);
    expect(review).toMatchObject({ key: 'review', status: 'waiting' });
    expect(
      (await outbox('kairos.events')).find(
        (event) => event.eventType === 'workflow-run.approval-requested',
      )?.payload,
    ).toEqual({
      runId: run.id,
      workflowId,
      automationId,
      stepRunId: review.id,
      stepKey: 'review',
      title: `Fix what ${taskId} found?`,
      timeoutAt: review.wakeAt,
    });

    // Only approvers decide.
    const approval = `${workflows()}/${workflowId}/runs/${run.id}/steps/${review.id}`;
    const editor = await asMember(app, orgId, ['member'], {
      projectRoles: { [projectId]: 'editor' },
    });
    await editor.post(`${approval}/approve`).send({}).expect(403);
    const approved = (
      await approver
        .post(`${approval}/approve`)
        .send({ comment: 'Go ahead' })
        .expect(200)
    ).body as Run;
    expect(
      approved.steps.find((step) => step.id === review.id)?.result,
    ).toEqual({
      outcome: 'approved',
      decidedBy: 'approver-1',
      comment: 'Go ahead',
    });
    const conflict = await approver.post(`${approval}/reject`).expect(409);
    expect(conflict.body.code).toBe('WORKFLOW_STEP_NOT_WAITING');

    // The fix sees what came before, and its success ends the run.
    const fix = current(approved);
    expect(fix.key).toBe('fix');
    const fixCommand = (await commands('task.create'))[2];
    expect(fixCommand.eventId).toBe(fix.id);
    expect(fixCommand.payload.task).toMatchObject({
      agentId: FIX_AGENT,
      description: expect.stringMatching(/; approver-1 said: Go ahead$/),
    });
    const fixTask = await created(fix.id);
    await ended(fixTask, 'succeeded');
    now = await read(workflowId, run.id);
    expect(now).toMatchObject({
      status: 'succeeded',
      currentStep: null,
      failure: null,
    });
    expect(
      (await outbox('kairos.events')).find(
        (event) => event.eventType === 'workflow-run.ended',
      )?.payload,
    ).toEqual({
      runId: run.id,
      workflowId,
      status: 'succeeded',
      failureCode: null,
    });
    // The run's tasks belong to the one automation run.
    expect(
      (
        await owner
          .get(`${project()}/automations/${automationId}/runs`)
          .expect(200)
      ).body.items,
    ).toHaveLength(1);
  });

  it('ends at an end step when rejected, and when nobody decides', async () => {
    const { workflowId, run } = await started();
    const taskId = await created(current(run).id);
    await ended(taskId, 'succeeded');
    const review = current(await read(workflowId, run.id));
    await approver
      .post(
        `${workflows()}/${workflowId}/runs/${run.id}/steps/${review.id}/reject`,
      )
      .expect(200);
    expect(await read(workflowId, run.id)).toMatchObject({
      status: 'failed',
      failure: { code: 'END', message: 'Not fixed.', stepKey: 'stopped' },
    });

    // Without onTimeout, an approval nobody decides fails the run.
    const second = await started({
      start: 'review',
      steps: { review: { type: 'approval', title: 'OK?', timeout: 'PT1H' } },
    });
    const waiting = current(second.run);
    expect(await app.get(WorkflowRunner).tick(new Date(waiting.wakeAt!))).toBe(
      1,
    );
    expect(await read(second.workflowId, second.run.id)).toMatchObject({
      status: 'failed',
      failure: { code: 'APPROVAL_TIMED_OUT', stepKey: 'review' },
    });
  });

  it('cancels a run and its task, even one not created yet', async () => {
    const { workflowId, run } = await started();
    const taskId = await created(current(run).id);
    await owner
      .post(`${workflows()}/${workflowId}/runs/${run.id}/cancel`)
      .set('If-Match', `"${run.version - 1}"`)
      .expect(412);
    const latest = await read(workflowId, run.id);
    const done = (
      await owner
        .post(`${workflows()}/${workflowId}/runs/${run.id}/cancel`)
        .set('If-Match', `"${latest.version}"`)
        .expect(200)
    ).body as Run;
    expect(done.status).toBe('cancelled');
    expect(current(done).status).toBe('cancelled');
    expect(await commands('task.cancel')).toMatchObject([
      { payload: { taskId } },
    ]);
    // Cancelling again changes nothing; the task's end changes nothing either.
    await owner
      .post(`${workflows()}/${workflowId}/runs/${run.id}/cancel`)
      .expect(200);
    await ended(taskId, 'failed');
    expect((await read(workflowId, run.id)).status).toBe('cancelled');

    // Cancelled before Hephaestus answered: the task is cancelled once known.
    const second = await started();
    await owner
      .post(`${workflows()}/${second.workflowId}/runs/${second.run.id}/cancel`)
      .expect(200);
    const late = await created(current(second.run).id);
    expect(
      (await commands('task.cancel')).map((command) => command.payload.taskId),
    ).toEqual([taskId, late]);
  });

  it("cancels the organization's running runs when its deletion is asked", async () => {
    const { workflowId, run } = await started();
    const taskId = await created(current(run).id);

    await app.get(EventInbox).receive('polis', {
      eventId: uuidv7(),
      eventType: 'organization.deletion-requested',
      schemaVersion: 1,
      aggregateId: orgId,
      aggregateVersion: 2,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload: { organizationId: orgId, deleteAfter: new Date().toISOString() },
    });

    const cancelled = await read(workflowId, run.id);
    expect(cancelled.status).toBe('cancelled');
    expect(current(cancelled).status).toBe('cancelled');
    expect(await commands('task.cancel')).toMatchObject([
      { payload: { taskId } },
    ]);
  });

  it('fails a task step Hephaestus refused', async () => {
    const { workflowId, run } = await started({
      start: 'only',
      steps: {
        only: {
          type: 'task',
          task: { agentId: AGENT, title: 'Only', instructions: 'Go.' },
        },
      },
    });
    await deliver(
      hephaestusEvent('task.create-rejected', uuidv7(), {
        idempotencyKey: current(run).id,
        automationId: null,
        code: 'AGENT_NOT_PUBLISHED',
        message: 'No such agent',
      }),
    );
    expect(await read(workflowId, run.id)).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'only' },
    });
  });

  it('keeps a cancellation that overtook its task until the task is known', async () => {
    const { workflowId, run } = await started();
    const taskId = uuidv7();
    // Hephaestus's task.cancelled handled before its task.created.
    await deliver(
      hephaestusEvent('task.cancelled', taskId, {
        topLevelTaskId: taskId,
        cancelledBy: 'user-2',
      }),
    );
    expect(current(await read(workflowId, run.id)).status).toBe('running');
    await created(current(run).id, taskId);
    const after = await read(workflowId, run.id);
    // The step ended cancelled and went to its onFailure (check, then later).
    expect(after.steps.find((step) => step.key === 'triage')).toMatchObject({
      status: 'completed',
      taskId,
      result: { outcome: 'cancelled' },
    });
    expect(after).toMatchObject({ status: 'running', currentStep: 'later' });
    // Held cancellations of tasks that never come are forgotten after a day.
    await deliver(
      hephaestusEvent('task.cancelled', uuidv7(), {
        topLevelTaskId: uuidv7(),
        cancelledBy: null,
      }),
    );
    const held = () =>
      app
        .get(DataSource)
        .query('SELECT task_id FROM workflow_task_cancellations') as Promise<
        unknown[]
      >;
    expect(await held()).toHaveLength(1);
    await app.get(WorkflowRunner).tick(new Date(Date.now() + 25 * HOUR));
    expect(await held()).toHaveLength(0);
  });

  it("starts a run by hand, as the workflow's own service account", async () => {
    const definition = {
      start: 'report',
      steps: {
        report: {
          type: 'task',
          task: {
            agentId: AGENT,
            title: 'Report for {{trigger.input.customer}}',
            instructions: 'Started by hand; no automation ({{automation.id}}).',
          },
          next: 'check',
        },
        check: {
          type: 'branch',
          cases: [
            {
              when: { field: 'trigger.input.urgent', equals: 'yes' },
              next: 'review',
            },
          ],
        },
        review: { type: 'approval', title: 'Send it?' },
      },
    };
    // Nothing published yet: nothing to start.
    const unpublished = (
      await owner.post(workflows()).send({ name: 'Draft only' }).expect(201)
    ).body as { id: string };
    const refused = await owner
      .post(`${workflows()}/${unpublished.id}/runs`)
      .send({})
      .expect(409);
    expect(refused.body.code).toBe('WORKFLOW_NOT_PUBLISHED');
    expect(accounts.created).toEqual([]);

    const { workflowId } = await publishedWorkflow(definition);
    // Approvers decide approvals; only those who manage automations start runs.
    await approver
      .post(`${workflows()}/${workflowId}/runs`)
      .send({})
      .expect(403);

    const run = (
      await owner
        .post(`${workflows()}/${workflowId}/runs`)
        .send({
          inputs: { customer: 'Acme', urgent: 'yes' },
          repositoryLinkId: LINK,
        })
        .expect(201)
    ).body as Run & { serviceAccountId: string };
    expect(run).toMatchObject({
      status: 'running',
      currentStep: 'report',
      automationId: null,
      automationRunId: null,
      startedBy: 'user-1',
      workItemId: null,
    });

    // Its own account, made with the caller's token, shown on the workflow.
    expect(accounts.created).toEqual([
      expect.objectContaining({
        organizationId: orgId,
        projectId,
        owner: { kind: 'workflow', id: workflowId },
        name: 'Nightly triage',
      }),
    ]);
    const [{ serviceAccountId, token }] = accounts.created;
    expect(token).toMatch(/^ey/);
    expect(run.serviceAccountId).toBe(serviceAccountId);
    const workflow = (
      await owner.get(`${workflows()}/${workflowId}`).expect(200)
    ).body as { serviceAccountId: string; version: number };
    expect(workflow.serviceAccountId).toBe(serviceAccountId);

    const [command] = await commands('task.create');
    expect(command.payload).toEqual({
      automationId: null,
      task: {
        agentId: AGENT,
        title: 'Report for Acme',
        description: 'Started by hand; no automation ().',
        serviceAccountId,
        repository: { linkId: LINK },
      },
    });
    expect(await kairosEvents('workflow-run.started')).toMatchObject([
      {
        payload: {
          runId: run.id,
          automationId: null,
          automationRunId: null,
          startedBy: 'user-1',
          workItemId: null,
        },
      },
    ]);

    // The task's end moves it on, like any step's (it fires nothing else).
    const taskId = await created(current(run).id);
    await ended(taskId, 'succeeded');
    const waiting = await read(workflowId, run.id);
    expect(waiting).toMatchObject({ status: 'running', currentStep: 'review' });
    expect(await kairosEvents('workflow-run.approval-requested')).toMatchObject(
      [{ payload: { automationId: null, stepKey: 'review' } }],
    );

    // Another start reuses the account; naming one uses that.
    await owner.post(`${workflows()}/${workflowId}/runs`).send({}).expect(201);
    const named = (
      await owner
        .post(`${workflows()}/${workflowId}/runs`)
        .send({ serviceAccountId: SERVICE_ACCOUNT })
        .expect(201)
    ).body as { serviceAccountId: string };
    expect(named.serviceAccountId).toBe(SERVICE_ACCOUNT);
    expect(accounts.created).toHaveLength(1);

    // Archiving disables it; an archived workflow can't be started.
    const latest = (await owner.get(`${workflows()}/${workflowId}`).expect(200))
      .body as { version: number };
    await owner
      .post(`${workflows()}/${workflowId}/archive`)
      .set('If-Match', `"${latest.version}"`)
      .expect(200);
    expect(accounts.disabled).toEqual([
      expect.objectContaining({ serviceAccountId }),
    ]);
    const archived = await owner
      .post(`${workflows()}/${workflowId}/runs`)
      .send({})
      .expect(409);
    expect(archived.body.code).toBe('WORKFLOW_ARCHIVED');
  });

  it('fails a task step without an agent outside work', async () => {
    const { workflowId } = await publishedWorkflow({
      start: 'only',
      steps: {
        only: { type: 'task', task: { title: 'Who?', instructions: 'Go.' } },
      },
    });
    const run = (
      await owner
        .post(`${workflows()}/${workflowId}/runs`)
        .send({ serviceAccountId: SERVICE_ACCOUNT })
        .expect(201)
    ).body as Run;
    expect(run).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'only' },
    });
    expect(current(run).result).toMatchObject({
      outcome: 'rejected',
      failureReason: 'AGENT_REQUIRED',
    });
    expect(await commands('task.create')).toEqual([]);
  });

  /** A work item Ergon holds, `responsible` the agent. */
  const workItemFor = (agentId: string) =>
    ({
      id: uuidv7(),
      organizationId: orgId,
      projectId,
      parentId: null,
      departmentId: DEPARTMENT,
      teamId: null,
      type: 'task',
      title: 'the quarterly report',
      description: 'For the board.',
      status: 'todo',
      blocked: false,
      priority: 'high',
      needsReview: true,
      requirements: [],
      expectedOutcome: null,
      constraints: [],
      acceptanceCriteria: [],
      dueAt: null,
      startedAt: null,
      completedAt: null,
      source: { kind: 'person', reference: null },
      templateId: null,
      templateVersion: null,
      responsible: { kind: 'agent', id: agentId, versionId: null },
      createdBy: {
        sub: 'user-1',
        subType: 'user',
        agentId: null,
        agentVersionId: null,
        taskId: null,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 2,
    }) as WorkItem;

  it('starts a run for work assigned to an agent, its tasks in the work', async () => {
    const { workflowId } = await publishedWorkflow({
      start: 'draft',
      steps: {
        draft: {
          type: 'task',
          task: {
            title: 'Draft {{trigger.workItem.title}}',
            instructions: 'Work item {{trigger.workItem.id}}.',
          },
          next: 'polish',
        },
        polish: {
          type: 'task',
          task: {
            agentId: FIX_AGENT,
            title: 'Polish it',
            instructions: 'Make it read well.',
          },
        },
      },
    });
    const automation = (
      await owner
        .post(`${project()}/automations`)
        .send({
          name: 'Reports go through drafting',
          trigger: { type: 'ergon.work-assigned', agentId: AGENT },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            workflow: { workflowId },
          },
        })
        .expect(201)
    ).body as { id: string };
    const item = workItemFor(AGENT);
    ergon.workItems.set(item.id, item);
    await app.get(EventInbox).receive('ergon', {
      eventId: uuidv7(),
      eventType: 'work-assignment.changed',
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: { sub: 'user-1', sub_type: 'user' },
      payload: {
        change: 'started',
        assignmentId: uuidv7(),
        workItemId: item.id,
        workItemTitle: item.title,
        assignee: { kind: 'agent', id: AGENT, versionId: null },
        role: 'responsible',
        reason: null,
      },
    });

    const [automationRun] = (
      await owner
        .get(`${project()}/automations/${automation.id}/runs`)
        .expect(200)
    ).body.items as { id: string; status: string; workflowRunId: string }[];
    expect(automationRun.status).toBe('created');
    const run = await read(workflowId, automationRun.workflowRunId);
    expect(run).toMatchObject({
      automationId: automation.id,
      automationRunId: automationRun.id,
      startedBy: null,
      workItemId: item.id,
    });
    const workContext = {
      workItemId: item.id,
      organizationId: orgId,
      departmentId: DEPARTMENT,
      teamId: null,
    };
    // The first step runs the agent the work was assigned to.
    const [draft] = await commands('task.create');
    expect(draft.payload).toMatchObject({
      automationId: automation.id,
      task: {
        agentId: AGENT,
        title: 'Draft the quarterly report',
        description: `Work item ${item.id}.`,
        workContext: { ...workContext, agentId: AGENT },
      },
    });
    // The next names its own agent; the work's context goes with it.
    const taskId = await created(current(run).id);
    await ended(taskId, 'succeeded');
    const [, polish] = await commands('task.create');
    expect(polish.payload).toMatchObject({
      task: {
        agentId: FIX_AGENT,
        workContext: { ...workContext, agentId: FIX_AGENT },
      },
    });
  });
  it("doesn't start an automation again for an assignment its own workflow made", async () => {
    const { workflowId } = await publishedWorkflow({
      start: 'handOver',
      steps: {
        handOver: {
          type: 'work',
          assign: { assignee: { kind: 'agent', id: FIX_AGENT } },
        },
      },
    });
    const automation = (
      await owner
        .post(`${project()}/automations`)
        .send({
          name: 'Hand work over',
          trigger: { type: 'ergon.work-assigned' },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            workflow: { workflowId },
          },
        })
        .expect(201)
    ).body as { id: string };
    const item = workItemFor(AGENT);
    ergon.workItems.set(item.id, item);
    const assigned = (agentId: string, commandId?: string) =>
      app.get(EventInbox).receive('ergon', {
        eventId: uuidv7(),
        eventType: 'work-assignment.changed',
        schemaVersion: 1,
        aggregateId: uuidv7(),
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId,
        actor: { sub: 'kairos', sub_type: 'service' },
        payload: {
          change: 'started',
          assignmentId: uuidv7(),
          workItemId: item.id,
          workItemTitle: item.title,
          assignee: { kind: 'agent', id: agentId, versionId: null },
          role: 'responsible',
          reason: null,
          ...(commandId ? { commandId } : {}),
        },
      });
    const runs = async () =>
      (
        await owner
          .get(`${project()}/automations/${automation.id}/runs`)
          .expect(200)
      ).body.items as { id: string; workflowRunId: string }[];

    await assigned(AGENT);
    const [first] = await runs();
    const [command] = (await outbox('ergon.commands')).filter(
      (sent) => sent.eventType === 'work-item.assign',
    );
    expect(command.payload).toMatchObject({
      automationId: automation.id,
      workItemId: item.id,
      assignee: { kind: 'agent', id: FIX_AGENT },
      role: 'responsible',
    });
    // Ergon announces the assignment the step made: no second run.
    ergon.workItems.set(item.id, { ...workItemFor(FIX_AGENT), id: item.id });
    await assigned(FIX_AGENT, command.eventId);
    expect(await runs()).toHaveLength(1);
    expect(first.workflowRunId).toBeTruthy();
    // A person's assignment of the same agent still starts it.
    await assigned(FIX_AGENT);
    expect(await runs()).toHaveLength(2);
  });
});
