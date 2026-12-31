import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';

type Run = {
  id: string;
  status: string;
  currentStep: string | null;
  failure: { code: string; message: string; stepKey: string | null } | null;
  steps: {
    id: string;
    key: string;
    type: string;
    status: string;
    result: Record<string, string | null> | null;
  }[];
};

/**
 * Workflows acting on Ergon's work (docs/workflows.md, Acting on work):
 * work steps send `work-item.create` and `work-item.transition` to Ergon
 * through the outbox and go on when Ergon answers.
 */
describe('Workflow work steps (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
  });

  afterEach(async () => {
    await app.close();
  });

  const workflows = () =>
    `/v1/organizations/${orgId}/projects/${projectId}/workflows`;

  /** A published workflow, started by hand with `inputs`; its run. */
  const startedByHand = async (
    definition: object,
    inputs: Record<string, string> = {},
  ) => {
    const workflow = (
      await owner.post(workflows()).send({ name: 'Follow-ups' }).expect(201)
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
    const run = (
      await owner
        .post(`${workflows()}/${workflow.id}/runs`)
        .send({ inputs, serviceAccountId: SERVICE_ACCOUNT })
        .expect(201)
    ).body as Run;
    return { workflowId: workflow.id, run };
  };

  const read = async (workflowId: string, runId: string) =>
    (await owner.get(`${workflows()}/${workflowId}/runs/${runId}`).expect(200))
      .body as Run;

  const ergonCommands = async (eventType: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          ['ergon.commands'],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    )
      .map((row) => row.message)
      .filter((command) => command.eventType === eventType);

  /** Ergon's answer to a command, through the inbox. */
  const answer = (
    eventType: string,
    aggregateId: string,
    payload: Record<string, unknown>,
  ) =>
    app.get(EventInbox).receive('ergon', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: { sub: 'kairos', sub_type: 'service' },
      payload,
    });

  const madeWork = (key: string, id: string, status = 'backlog') =>
    answer('work-item.created', id, {
      idempotencyKey: key,
      workItem: {
        id,
        organizationId: orgId,
        projectId,
        parentId: null,
        departmentId: null,
        teamId: null,
        type: 'bug',
        title: 'Follow up',
        status,
        priority: 'medium',
        needsReview: false,
        dueAt: null,
        source: { kind: 'automation', reference: null },
        createdBy: { sub: 'kairos', subType: 'service' },
        version: 1,
      },
    });

  const current = (run: Run) => run.steps[run.steps.length - 1];

  it('creates work, moves it, and goes on with what Ergon answered', async () => {
    const parent = uuidv7();
    const { workflowId, run } = await startedByHand(
      {
        start: 'make',
        steps: {
          make: {
            type: 'work',
            create: {
              type: 'bug',
              title: 'Follow up for {{trigger.input.customer}}',
              description: 'Started by run {{run.id}}.',
              acceptanceCriteria: [
                'Reply to {{trigger.input.customer}}',
                '{{trigger.input.note}}',
              ],
              priority: 'high',
              parentId: '{{trigger.input.parent}}',
            },
            next: 'plan',
          },
          plan: {
            type: 'work',
            transition: {
              workItemId: '{{steps.make.workItemId}}',
              action: 'plan',
              reason: 'Planned by run {{run.id}}',
            },
            next: 'check',
          },
          check: {
            type: 'branch',
            cases: [
              {
                when: { field: 'steps.plan.outcome', equals: 'unchanged' },
                next: 'already',
              },
            ],
          },
          already: {
            type: 'end',
            outcome: 'failed',
            message: 'Already planned.',
          },
        },
      },
      { customer: 'Acme', parent },
    );
    expect(run.status).toBe('running');
    expect(current(run)).toMatchObject({
      key: 'make',
      type: 'work',
      status: 'running',
    });

    const [create] = await ergonCommands('work-item.create');
    expect(create).toMatchObject({
      eventId: current(run).id,
      organizationId: orgId,
      projectId,
      actor: { sub: 'kairos' },
      payload: {
        automationId: null,
        workItem: {
          projectId,
          type: 'bug',
          title: 'Follow up for Acme',
          description: `Started by run ${run.id}.`,
          acceptanceCriteria: [{ key: 'AC-1', description: 'Reply to Acme' }],
          priority: 'high',
          parentId: parent,
        },
      },
    });

    // An answer to some other command changes nothing.
    await madeWork(uuidv7(), uuidv7());
    expect(current(await read(workflowId, run.id)).status).toBe('running');

    const workItemId = uuidv7();
    await madeWork(current(run).id, workItemId);
    let now = await read(workflowId, run.id);
    expect(now.steps[0].result).toEqual({
      outcome: 'created',
      workItemId,
      status: 'backlog',
      failureReason: null,
    });
    expect(current(now)).toMatchObject({ key: 'plan', status: 'running' });
    const [transition] = await ergonCommands('work-item.transition');
    expect(transition).toMatchObject({
      eventId: current(now).id,
      payload: {
        automationId: null,
        workItemId,
        action: 'plan',
        reason: `Planned by run ${run.id}`,
      },
    });

    await answer('work-item.transition-completed', workItemId, {
      idempotencyKey: current(now).id,
      automationId: null,
      workItemId,
      action: 'plan',
      from: 'backlog',
      to: 'todo',
      changed: true,
    });
    now = await read(workflowId, run.id);
    expect(now.steps[1].result).toEqual({
      outcome: 'moved',
      workItemId,
      status: 'todo',
      failureReason: null,
    });
    expect(now.status).toBe('succeeded');

    // A redelivered answer finds nothing running.
    await answer('work-item.transition-completed', workItemId, {
      idempotencyKey: now.steps[1].id,
      automationId: null,
      workItemId,
      action: 'plan',
      from: 'todo',
      to: 'todo',
      changed: false,
    });
    expect((await read(workflowId, run.id)).steps).toHaveLength(3);
  });

  it("follows Ergon's refusals to onFailure, or fails the run", async () => {
    const definition = {
      start: 'submit',
      steps: {
        submit: {
          type: 'work',
          transition: {
            workItemId: '{{trigger.input.item}}',
            action: 'submit',
          },
          onFailure: 'cancel',
        },
        cancel: {
          type: 'work',
          transition: {
            workItemId: '{{trigger.input.item}}',
            action: 'cancel',
          },
        },
      },
    };
    const item = uuidv7();
    const { workflowId, run } = await startedByHand(definition, { item });
    await answer('work-item.transition-rejected', current(run).id, {
      idempotencyKey: current(run).id,
      automationId: null,
      workItemId: item,
      code: 'INVALID_TRANSITION',
      message: 'backlog → submit',
    });
    let now = await read(workflowId, run.id);
    expect(now.steps[0].result).toEqual({
      outcome: 'rejected',
      workItemId: item,
      status: null,
      failureReason: 'INVALID_TRANSITION',
    });
    expect(current(now)).toMatchObject({ key: 'cancel', status: 'running' });

    await answer('work-item.transition-rejected', current(now).id, {
      idempotencyKey: current(now).id,
      automationId: null,
      workItemId: item,
      code: 'PROJECT_ARCHIVED',
      message: 'Archived',
    });
    now = await read(workflowId, run.id);
    expect(now).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'cancel' },
    });
    expect(now.failure?.message).toContain('PROJECT_ARCHIVED');
  });

  it('fails a create Ergon refused', async () => {
    const { workflowId, run } = await startedByHand({
      start: 'make',
      steps: {
        make: { type: 'work', create: { type: 'task', title: 'Plan it' } },
      },
    });
    await answer('work-item.create-rejected', current(run).id, {
      idempotencyKey: current(run).id,
      automationId: null,
      code: 'PROJECT_ARCHIVED',
      message: 'Archived',
    });
    expect(await read(workflowId, run.id)).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'make' },
    });
  });

  it('refuses at once what names no work item, sending nothing', async () => {
    const { workflowId, run } = await startedByHand(
      {
        start: 'own',
        steps: {
          own: {
            type: 'work',
            transition: { action: 'start' },
            onFailure: 'named',
          },
          named: {
            type: 'work',
            transition: {
              workItemId: '{{trigger.input.item}}',
              action: 'start',
            },
          },
        },
      },
      { item: 'not-an-id' },
    );
    expect(run.steps.map((step) => step.result)).toEqual([
      {
        outcome: 'rejected',
        workItemId: null,
        status: null,
        failureReason: 'WORK_ITEM_REQUIRED',
      },
      {
        outcome: 'rejected',
        workItemId: null,
        status: null,
        failureReason: 'INVALID_WORK_ITEM_ID',
      },
    ]);
    expect(await read(workflowId, run.id)).toMatchObject({
      status: 'failed',
      failure: { code: 'STEP_FAILED', stepKey: 'named' },
    });
    expect(await ergonCommands('work-item.transition')).toEqual([]);
  });

  it('assigns work and goes on with the assignment', async () => {
    const workItemId = uuidv7();
    const agentId = uuidv7();
    const { workflowId, run } = await startedByHand(
      {
        start: 'assign',
        steps: {
          assign: {
            type: 'work',
            assign: {
              workItemId: '{{trigger.input.item}}',
              assignee: { kind: 'agent', id: '{{trigger.input.agent}}' },
              reason: 'Picked by {{workflow.id}}',
            },
            next: 'review',
          },
          review: {
            type: 'work',
            assign: {
              workItemId: '{{trigger.input.item}}',
              assignee: { kind: 'team', id: '{{trigger.input.agent}}' },
              role: 'reviewer',
            },
            onFailure: 'stop',
          },
          stop: { type: 'end', outcome: 'failed' },
        },
      },
      { item: workItemId, agent: agentId },
    );
    const [command] = await ergonCommands('work-item.assign');
    expect(command.eventId).toBe(current(run).id);
    expect(command.payload).toEqual({
      automationId: null,
      workItemId,
      assignee: { kind: 'agent', id: agentId },
      role: 'responsible',
      reason: `Picked by ${workflowId}`,
    });
    const assignmentId = uuidv7();
    await answer('work-item.assign-completed', assignmentId, {
      idempotencyKey: command.eventId,
      automationId: null,
      workItemId,
      assignmentId,
      assignee: { kind: 'agent', id: agentId, versionId: null },
      role: 'responsible',
      changed: true,
    });
    let now = await read(workflowId, run.id);
    expect(now.steps[0].result).toEqual({
      outcome: 'assigned',
      workItemId,
      assignmentId,
      failureReason: null,
    });
    const [, review] = await ergonCommands('work-item.assign');
    expect(review.payload).toMatchObject({
      assignee: { kind: 'team', id: agentId },
      role: 'reviewer',
    });
    await answer('work-item.assign-rejected', review.eventId, {
      idempotencyKey: review.eventId,
      automationId: null,
      workItemId,
      code: 'UNKNOWN_ASSIGNEE',
      message: 'No such team.',
    });
    now = await read(workflowId, run.id);
    expect(now.steps[1].result).toMatchObject({
      outcome: 'rejected',
      failureReason: 'UNKNOWN_ASSIGNEE',
    });
    expect(now.status).toBe('failed');
    expect(current(now).key).toBe('stop');
  });

  it("refuses at once an assignee that isn't an ID", async () => {
    const { workflowId, run } = await startedByHand(
      {
        start: 'assign',
        steps: {
          assign: {
            type: 'work',
            assign: {
              workItemId: uuidv7(),
              assignee: { kind: 'person', id: '{{trigger.input.who}}' },
            },
          },
        },
      },
      { who: 'someone' },
    );
    expect(run.steps[0].result).toMatchObject({
      outcome: 'rejected',
      failureReason: 'INVALID_ASSIGNEE_ID',
    });
    expect((await read(workflowId, run.id)).status).toBe('failed');
    expect(await ergonCommands('work-item.assign')).toEqual([]);
  });

  it('ignores an answer once the run was cancelled', async () => {
    const { workflowId, run } = await startedByHand({
      start: 'make',
      steps: {
        make: {
          type: 'work',
          create: { type: 'task', title: 'Plan it' },
          next: 'stop',
        },
        stop: { type: 'end', outcome: 'failed' },
      },
    });
    const running = await owner
      .get(`${workflows()}/${workflowId}/runs/${run.id}`)
      .expect(200);
    await owner
      .post(`${workflows()}/${workflowId}/runs/${run.id}/cancel`)
      .set('If-Match', running.headers.etag as string)
      .expect(200);
    await madeWork(current(run).id, uuidv7());
    const now = await read(workflowId, run.id);
    expect(now.status).toBe('cancelled');
    expect(now.steps).toHaveLength(1);
    expect(now.steps[0].status).toBe('cancelled');
  });
});
