import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { ScheduleRunner } from '@kairos/automations';
import { EventInbox, type DomainEvent } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const TRIAGE_AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a5';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a4';
const USER = '0193a1b2-c3d4-7e5f-8a9b-0000000000b1';

describe('Task outcome automations (e2e)', () => {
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

  const automations = () =>
    `/v1/organizations/${orgId}/projects/${projectId}/automations`;

  const body = (trigger: Record<string, unknown> = {}) => ({
    name: 'Triage failures',
    trigger: { type: 'hephaestus.task', outcomes: ['failed'], ...trigger },
    action: {
      serviceAccountId: SERVICE_ACCOUNT,
      task: {
        agentId: TRIAGE_AGENT,
        title: 'Why did {{task.id}} fail?',
        instructions:
          'Task {{task.id}} of agent {{agent.id}} failed: {{task.failureReason}}.',
      },
    },
  });

  type Automation = { id: string; trigger: Record<string, unknown> };

  const create = async (trigger: Record<string, unknown> = {}) =>
    (await owner.post(automations()).send(body(trigger)).expect(201))
      .body as Automation;

  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('hephaestus', event);

  const outcome = (
    eventType: 'task.failed' | 'task.succeeded' | 'task.paused',
    payload: Record<string, unknown> = {},
    project = projectId,
  ): DomainEvent => {
    const taskId = (payload.taskId as string | undefined) ?? uuidv7();
    return {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: taskId,
      aggregateVersion: 3,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: project,
      actor: null,
      payload: {
        taskId,
        topLevelTaskId: taskId,
        agentId: AGENT,
        requestedBy: USER,
        ...(eventType === 'task.failed'
          ? { failureReason: 'verification_failed' }
          : eventType === 'task.paused'
            ? { scope: 'agent' }
            : { primaryArtifactId: uuidv7(), artifactIds: [] }),
        ...payload,
      },
    };
  };

  const created = (runId: string, taskId: string): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'task.created',
    schemaVersion: 1,
    aggregateId: taskId,
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: null,
    payload: {
      taskId,
      parentTaskId: null,
      topLevelTaskId: taskId,
      agentId: AGENT,
      agentVersionId: uuidv7(),
      serviceAccountId: SERVICE_ACCOUNT,
      requestedBy: 'kairos',
      idempotencyKey: runId,
      status: 'queued',
      taskTemplateId: null,
      taskTemplateVersion: null,
      workContext: null,
    },
  });

  const outbox = async (exchange: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          [exchange],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    ).map((row) => row.message);

  const runs = async (automationId: string) =>
    (await owner.get(`${automations()}/${automationId}/runs`).expect(200)).body
      .items as Record<string, unknown>[];

  /** A task started by another automation (a schedule), with its run's answer. */
  const automationTask = async (name = 'Nightly') => {
    const scheduled = (
      await owner
        .post(automations())
        .send({
          name,
          trigger: { type: 'schedule', cron: '0 3 * * *' },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            task: { agentId: AGENT, title: 'Nightly', instructions: 'Go.' },
          },
        })
        .expect(201)
    ).body as { id: string; nextFireAt: string };
    await app.get(ScheduleRunner).tick(new Date(scheduled.nextFireAt));
    const [run] = await runs(scheduled.id);
    const taskId = uuidv7();
    await deliver(created(run.id as string, taskId));
    return { automationId: scheduled.id, taskId };
  };

  it('starts a task when a task of its project fails', async () => {
    const automation = await create({ repositoryLinkId: LINK });
    expect(automation.trigger).toEqual({
      type: 'hephaestus.task',
      outcomes: ['failed'],
      agentId: null,
      failureReasons: null,
      includeSubtasks: false,
      includeAutomationTasks: false,
      repositoryLinkId: LINK,
    });

    const failed = outcome('task.failed');
    const taskId = (failed.payload as { taskId: string }).taskId;
    await deliver(failed);
    await deliver({ ...failed });

    const [run, ...others] = await runs(automation.id);
    expect(others).toEqual([]);
    expect(run).toMatchObject({
      status: 'requested',
      event: {
        eventId: failed.eventId,
        type: 'hephaestus.task',
        sourceTaskId: taskId,
        outcome: 'failed',
        agentId: AGENT,
        failureReason: 'verification_failed',
      },
    });
    const [command] = await outbox('hephaestus.commands');
    expect(command).toMatchObject({
      eventId: run.id,
      payload: {
        automationId: automation.id,
        task: {
          agentId: TRIAGE_AGENT,
          title: `Why did ${taskId} fail?`,
          description: `Task ${taskId} of agent ${AGENT} failed: verification_failed.`,
          serviceAccountId: SERVICE_ACCOUNT,
          repository: { linkId: LINK },
        },
      },
    });
    expect(command.payload.task).not.toHaveProperty('untrustedInputs');
    expect(await outbox('kairos.events')).toMatchObject([
      {
        eventType: 'automation.triggered',
        payload: {
          automationId: automation.id,
          runId: run.id,
          triggerType: 'hephaestus.task.failed',
          sourceEventId: failed.eventId,
          webhookDeliveryId: null,
        },
      },
    ]);
  });

  it('fires only for its outcomes, agent, reasons, project and top-level tasks', async () => {
    const automation = await create({
      outcomes: ['failed', 'paused'],
      agentId: AGENT,
      failureReasons: ['timeout'],
    });
    await deliver(outcome('task.succeeded'));
    await deliver(outcome('task.failed'));
    await deliver(
      outcome('task.failed', {
        failureReason: 'timeout',
        agentId: TRIAGE_AGENT,
      }),
    );
    await deliver(
      outcome(
        'task.failed',
        { failureReason: 'timeout' },
        polis.project(orgId),
      ),
    );
    await deliver(
      outcome('task.failed', {
        failureReason: 'timeout',
        topLevelTaskId: uuidv7(),
      }),
    );
    expect(await runs(automation.id)).toEqual([]);

    await deliver(outcome('task.failed', { failureReason: 'timeout' }));
    await deliver(outcome('task.paused'));
    expect(
      (await runs(automation.id)).map(
        (run) => (run.event as { outcome: string }).outcome,
      ),
    ).toEqual(['paused', 'failed']);
  });

  it("never loops on automations' tasks", async () => {
    const plain = await create();
    const including = await create({ includeAutomationTasks: true });

    // Another automation's task: only with includeAutomationTasks.
    const nightly = await automationTask();
    await deliver(
      outcome('task.failed', { taskId: nightly.taskId, requestedBy: 'kairos' }),
    );
    expect(await runs(plain.id)).toEqual([]);
    const [run] = await runs(including.id);
    expect(run.event).toMatchObject({ sourceTaskId: nightly.taskId });

    // The task it started failing fires neither (its own, and one started
    // by a task outcome automation).
    const ownTask = uuidv7();
    await deliver(created(run.id as string, ownTask));
    await deliver(
      outcome('task.failed', { taskId: ownTask, requestedBy: 'kairos' }),
    );
    expect(await runs(including.id)).toHaveLength(1);
    expect(await runs(plain.id)).toEqual([]);
  });

  it('waits for the run that started a task before deciding', async () => {
    const including = await create({ includeAutomationTasks: true });
    const scheduled = (
      await owner
        .post(automations())
        .send({
          name: 'Nightly',
          trigger: { type: 'schedule', cron: '0 3 * * *' },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            task: { agentId: AGENT, title: 'Nightly', instructions: 'Go.' },
          },
        })
        .expect(201)
    ).body as { id: string; nextFireAt: string };
    await app.get(ScheduleRunner).tick(new Date(scheduled.nextFireAt));
    const [nightlyRun] = await runs(scheduled.id);
    const taskId = uuidv7();

    // Its failure before Hephaestus's task.created: retried, not dropped.
    const failed = outcome('task.failed', { taskId, requestedBy: 'kairos' });
    await expect(deliver(failed)).rejects.toThrow(/no run has it yet/);
    expect(await runs(including.id)).toEqual([]);

    await deliver(created(nightlyRun.id as string, taskId));
    await deliver(failed);
    expect(await runs(including.id)).toHaveLength(1);
  });

  it('refuses what it can never use', async () => {
    const refused = await owner
      .post(automations())
      .send(body({ outcomes: ['succeeded'], failureReasons: ['timeout'] }))
      .expect(400);
    expect(refused.body.errors).toMatchObject([
      { pointer: '/trigger/failureReasons' },
    ]);
    await owner
      .post(automations())
      .send(body({ outcomes: [] }))
      .expect(400);
    await owner
      .post(automations())
      .send(body({ outcomes: ['cancelled'] }))
      .expect(400);
    const unknown = await owner
      .post(automations())
      .send({
        ...body(),
        action: {
          ...body().action,
          task: {
            agentId: AGENT,
            title: '{{issue.title}}',
            instructions: 'Go.',
          },
        },
      })
      .expect(400);
    expect(unknown.body.errors).toMatchObject([
      { pointer: '/action/task/title' },
    ]);
  });
});
