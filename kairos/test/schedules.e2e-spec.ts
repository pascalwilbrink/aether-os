import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { ScheduleRunner } from '@kairos/automations';
import { EventInbox, type DomainEvent } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a4';
const DAY = 24 * 3_600_000;

describe('Scheduled automations (e2e)', () => {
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
    name: 'Daily triage',
    trigger: { type: 'schedule', cron: '0 9 * * *', ...trigger },
    action: {
      serviceAccountId: SERVICE_ACCOUNT,
      task: {
        agentId: AGENT,
        title: 'Triage for {{schedule.date}}',
        instructions: 'Look at what came in before {{schedule.time}}.',
      },
      concurrency: { key: '{{schedule.date}}', policy: 'skip' },
    },
  });

  type Automation = {
    id: string;
    status: string;
    nextFireAt: string | null;
    version: number;
  };

  const create = async (trigger: Record<string, unknown> = {}) =>
    (await owner.post(automations()).send(body(trigger)).expect(201))
      .body as Automation;

  const read = async (id: string) =>
    (await owner.get(`${automations()}/${id}`).expect(200)).body as Automation;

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

  const tick = (at: Date | string) =>
    app.get(ScheduleRunner).tick(new Date(at));

  it('fires a schedule when it comes due, once, and moves on', async () => {
    const automation = await create({ repositoryLinkId: LINK });
    expect(automation).toMatchObject({
      status: 'active',
      version: 1,
      trigger: {
        type: 'schedule',
        cron: '0 9 * * *',
        timezone: 'UTC',
        repositoryLinkId: LINK,
      },
    });
    const due = new Date(automation.nextFireAt!);
    expect(due.getTime()).toBeGreaterThan(Date.now());
    expect(due.getTime()).toBeLessThanOrEqual(Date.now() + DAY);
    expect(due.getUTCHours()).toBe(9);

    // Not yet.
    expect(await tick(new Date(due.getTime() - 1000))).toBe(0);
    expect(await runs(automation.id)).toEqual([]);

    expect(await tick(due)).toBe(1);
    const date = due.toISOString().slice(0, 10);
    const [run] = await runs(automation.id);
    expect(run).toMatchObject({
      status: 'requested',
      event: {
        type: 'schedule',
        scheduledFor: due.toISOString(),
        missed: 0,
      },
    });
    const [command] = await outbox('hephaestus.commands');
    expect(command).toMatchObject({
      eventId: run.id,
      eventType: 'task.create',
      organizationId: orgId,
      projectId,
      payload: {
        automationId: automation.id,
        task: {
          agentId: AGENT,
          title: `Triage for ${date}`,
          description: `Look at what came in before ${due.toISOString()}.`,
          serviceAccountId: SERVICE_ACCOUNT,
          repository: { linkId: LINK },
          concurrency: { key: `${automation.id}:${date}`, policy: 'skip' },
        },
      },
    });
    // Nothing anyone wrote: no untrusted inputs.
    expect(command.payload.task).not.toHaveProperty('untrustedInputs');
    expect(await outbox('kairos.events')).toMatchObject([
      {
        eventType: 'automation.triggered',
        payload: {
          automationId: automation.id,
          runId: run.id,
          triggerType: 'schedule',
          sourceEventId: (run.event as { eventId: string }).eventId,
          webhookDeliveryId: null,
        },
      },
    ]);

    // The next day's, and the definition's version doesn't move.
    const after = await read(automation.id);
    expect(after.nextFireAt).toBe(new Date(due.getTime() + DAY).toISOString());
    expect(after.version).toBe(1);

    // Ticking again at the same time fires nothing.
    expect(await tick(due)).toBe(0);
    expect(await outbox('hephaestus.commands')).toHaveLength(1);

    // Hephaestus's answer lands on the run.
    const taskId = uuidv7();
    await app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType: 'task.created',
      schemaVersion: 1,
      aggregateId: taskId,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: { taskId, idempotencyKey: run.id, automationId: automation.id },
    } as DomainEvent);
    expect(await runs(automation.id)).toMatchObject([
      { status: 'created', taskId },
    ]);
  });

  it('fires once for the latest of the times it missed', async () => {
    const automation = await create();
    const due = new Date(automation.nextFireAt!);

    // Kairos was down for three days and an hour.
    const back = new Date(due.getTime() + 3 * DAY + 3_600_000);
    expect(await tick(back)).toBe(1);
    expect(await runs(automation.id)).toMatchObject([
      {
        event: {
          type: 'schedule',
          scheduledFor: new Date(due.getTime() + 3 * DAY).toISOString(),
          missed: 3,
        },
      },
    ]);
    expect((await read(automation.id)).nextFireAt).toBe(
      new Date(due.getTime() + 4 * DAY).toISOString(),
    );
  });

  it('fires nothing while the organization is being deleted, and again once it is kept', async () => {
    const automation = await create();
    const due = new Date(automation.nextFireAt!);
    const polisEvent = (eventType: string, version: number) =>
      app.get(EventInbox).receive('polis', {
        eventId: uuidv7(),
        eventType,
        schemaVersion: 1,
        aggregateId: orgId,
        aggregateVersion: version,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId: null,
        actor: null,
        payload: { organizationId: orgId },
      });

    await polisEvent('organization.deletion-requested', 2);
    expect(await tick(new Date(due.getTime() + DAY))).toBe(0);
    expect(await runs(automation.id)).toEqual([]);

    // An older event doesn't move it back.
    await polisEvent('organization.reactivated', 1);
    expect(await tick(new Date(due.getTime() + DAY))).toBe(0);

    await polisEvent('organization.deletion-cancelled', 3);
    expect(await tick(new Date(due.getTime() + DAY))).toBe(1);
    expect(await runs(automation.id)).toMatchObject([
      { event: { type: 'schedule', missed: 1 } },
    ]);
  });

  it('skips the times it was paused for, and fires nothing archived', async () => {
    const automation = await create();
    const due = new Date(automation.nextFireAt!);

    const paused = (
      await owner.post(`${automations()}/${automation.id}/pause`).expect(200)
    ).body as Automation;
    expect(paused.nextFireAt).toBeNull();
    expect(await tick(new Date(due.getTime() + 2 * DAY))).toBe(0);

    // Resumed: from now on, nothing missed while paused.
    const resumed = (
      await owner.post(`${automations()}/${automation.id}/resume`).expect(200)
    ).body as Automation;
    expect(resumed.nextFireAt).toBe(due.toISOString());

    // Another schedule: the next time is the new one's.
    const changed = (
      await owner
        .put(`${automations()}/${automation.id}`)
        .send(body({ cron: '30 6 * * *', timezone: 'Europe/Amsterdam' }))
        .expect(200)
    ).body as Automation;
    const next = new Date(changed.nextFireAt!);
    expect([5, 4]).toContain(next.getUTCHours()); // 6:30 in Amsterdam.
    expect(next.getUTCMinutes()).toBe(30);

    await owner.post(`${automations()}/${automation.id}/archive`).expect(200);
    expect((await read(automation.id)).nextFireAt).toBeNull();
    expect(await tick(new Date(due.getTime() + 10 * DAY))).toBe(0);
    expect(await runs(automation.id)).toEqual([]);
  });

  it('refuses expressions it cannot read, too frequent, or a task with other fields', async () => {
    const refused = async (
      trigger: Record<string, unknown>,
      action?: Record<string, unknown>,
    ) =>
      (
        await owner
          .post(automations())
          .send({ ...body(trigger), ...(action ? { action } : {}) })
          .expect(400)
      ).body as { errors: { pointer: string }[] };

    expect((await refused({ cron: '0 0 9 * * *' })).errors).toMatchObject([
      { pointer: '/trigger/cron' },
    ]);
    expect((await refused({ cron: '* * * * *' })).errors).toMatchObject([
      { pointer: '/trigger/cron' },
    ]);
    expect((await refused({ timezone: 'Mars/Olympus' })).errors).toMatchObject([
      { pointer: '/trigger/timezone' },
    ]);
    expect(
      (
        await refused(
          {},
          {
            serviceAccountId: SERVICE_ACCOUNT,
            task: {
              agentId: AGENT,
              title: 'Triage {{issue.number}}',
              instructions: 'Go.',
            },
          },
        )
      ).errors,
    ).toMatchObject([{ pointer: '/action/task/title' }]);
  });

  it('lists other triggers without a next time', async () => {
    const issue = (
      await owner
        .post(automations())
        .send({
          name: 'Bugs',
          trigger: { type: 'github.issue', event: 'github.issue.opened' },
          action: body().action,
        })
        .expect(400)
    ).body as { errors: { pointer: string }[] };
    // An issue's task can't use the schedule's fields either.
    expect(issue.errors).toMatchObject([
      { pointer: '/action/task/title' },
      { pointer: '/action/task/instructions' },
      { pointer: '/action/concurrency/key' },
    ]);
    const created = (
      await owner
        .post(automations())
        .send({
          name: 'Bugs',
          trigger: { type: 'github.issue', event: 'github.issue.opened' },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            task: { agentId: AGENT, title: 'Fix it', instructions: 'Go.' },
          },
        })
        .expect(201)
    ).body as Automation;
    expect(created.nextFireAt).toBeNull();
  });
});
