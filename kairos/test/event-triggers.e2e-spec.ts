import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent, type EventActor } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const OTHER_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a3';
const LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a4';
const USER = '0193a1b2-c3d4-7e5f-8a9b-0000000000b1';

describe('Event triggers (e2e)', () => {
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

  const project = () => `/v1/organizations/${orgId}/projects/${projectId}`;
  const automations = () => `${project()}/automations`;

  const body = (trigger: Record<string, unknown>, task?: object) => ({
    name: 'Review work',
    trigger: { type: 'event', ...trigger },
    action: {
      serviceAccountId: SERVICE_ACCOUNT,
      task: task ?? {
        agentId: AGENT,
        title: 'Review {{workItem.title}}',
        instructions: 'Work {{workItem.id}} moved from {{from}} to {{to}}.',
      },
    },
  });

  const create = async (
    trigger: Record<string, unknown>,
    task?: object,
  ): Promise<{ id: string; trigger: Record<string, unknown> }> =>
    (await owner.post(automations()).send(body(trigger, task)).expect(201))
      .body;

  const runs = async (automationId: string) =>
    (await owner.get(`${automations()}/${automationId}/runs`).expect(200)).body
      .items as Record<string, unknown>[];

  const outbox = async (exchange: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          [exchange],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    ).map((row) => row.message);

  const workItemId = uuidv7();

  const statusChanged = (
    to: string,
    overrides: Partial<DomainEvent> = {},
  ): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'work-item.status-changed',
    schemaVersion: 1,
    aggregateId: workItemId,
    aggregateVersion: 4,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: { sub: USER, sub_type: 'user' },
    payload: {
      workItem: {
        id: workItemId,
        parentId: null,
        departmentId: null,
        teamId: null,
        type: 'feature',
        title: 'CSV exports',
        status: to,
        priority: 'high',
        needsReview: true,
        dueAt: null,
        source: { kind: 'person', reference: null },
        templateId: null,
        templateVersion: null,
      },
      from: 'in_progress',
      to,
      action: 'submit',
      reason: null,
    },
    ...overrides,
  });

  it('lists the catalogue to any signed-in caller', async () => {
    const { items } = (await owner.get('/v1/automation-events').expect(200))
      .body as {
      items: { event: string; service: string; fields: { name: string }[] }[];
    };
    const statusEvent = items.find(
      (item) => item.event === 'ergon.work-item.status-changed',
    );
    expect(statusEvent).toMatchObject({ service: 'ergon' });
    expect(statusEvent!.fields.map((field) => field.name)).toContain('to');
    expect(items.map((item) => item.event)).toContain('proxenos.git.pushed');
  });

  it('checks the event, `when` and the fields when saving', async () => {
    const refused = await owner
      .post(automations())
      .send(
        body(
          {
            event: 'polis.organization.suspended',
          },
          { agentId: AGENT, title: 'x', instructions: 'y' },
        ),
      )
      .expect(400);
    expect(refused.body.errors).toEqual([
      expect.objectContaining({ pointer: '/trigger/event' }),
    ]);

    const badWhen = await owner
      .post(automations())
      .send(
        body({
          event: 'ergon.work-item.status-changed',
          when: { field: 'issue.number', equals: '1' },
        }),
      )
      .expect(400);
    expect(badWhen.body.errors).toEqual([
      expect.objectContaining({ pointer: '/trigger/when/field' }),
    ]);

    const badField = await owner
      .post(automations())
      .send(
        body(
          { event: 'proxenos.git.pushed' },
          { agentId: AGENT, title: '{{issue.title}}', instructions: 'y' },
        ),
      )
      .expect(400);
    expect(badField.body.errors).toEqual([
      expect.objectContaining({ pointer: '/action/task/title' }),
    ]);
  });

  it('starts a task when the event matches, once per event', async () => {
    const automation = await create({
      event: 'ergon.work-item.status-changed',
      when: { field: 'to', equals: 'in_review' },
    });
    expect(automation.trigger).toEqual({
      type: 'event',
      event: 'ergon.work-item.status-changed',
      when: { field: 'to', equals: 'in_review' },
      includeServiceAccounts: false,
      repositoryLinkId: null,
    });

    const inbox = app.get(EventInbox);
    await inbox.receive('ergon', statusChanged('done'));
    expect(await runs(automation.id)).toEqual([]);

    const event = statusChanged('in_review');
    await inbox.receive('ergon', event);
    await inbox.receive('ergon', { ...event });

    const [run, ...others] = await runs(automation.id);
    expect(others).toEqual([]);
    expect(run).toMatchObject({
      status: 'requested',
      event: {
        eventId: event.eventId,
        type: 'event',
        event: 'ergon.work-item.status-changed',
        fields: expect.objectContaining({
          'workItem.id': workItemId,
          to: 'in_review',
        }),
      },
    });
    const [command] = await outbox('hephaestus.commands');
    expect(command).toMatchObject({
      eventId: run.id,
      payload: {
        automationId: automation.id,
        task: {
          agentId: AGENT,
          title: 'Review CSV exports',
          description: `Work ${workItemId} moved from in_progress to in_review.`,
          serviceAccountId: SERVICE_ACCOUNT,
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
          triggerType: 'ergon.work-item.status-changed',
          sourceEventId: event.eventId,
          webhookDeliveryId: null,
        },
      },
    ]);
  });

  it("follows the loop rules and the automation's project", async () => {
    const quiet = await create({ event: 'ergon.work-item.status-changed' });
    const agents = await create({
      event: 'ergon.work-item.status-changed',
      includeServiceAccounts: true,
    });
    const inbox = app.get(EventInbox);
    const agent: EventActor = {
      sub: OTHER_ACCOUNT,
      sub_type: 'service_account',
      act: { sub: 'hephaestus' },
    };
    const own: EventActor = { ...agent, sub: SERVICE_ACCOUNT };
    const asAutomation: EventActor = { ...agent, act: { sub: 'kairos' } };

    await inbox.receive('ergon', statusChanged('in_review', { actor: agent }));
    await inbox.receive('ergon', statusChanged('in_review', { actor: own }));
    await inbox.receive(
      'ergon',
      statusChanged('in_review', { actor: asAutomation }),
    );
    await inbox.receive(
      'ergon',
      statusChanged('in_review', { projectId: polis.project(orgId) }),
    );
    await inbox.receive(
      'ergon',
      statusChanged('in_review', { organizationId: polis.organization() }),
    );

    expect(await runs(quiet.id)).toEqual([]);
    // Only the other agent's: its own account's and Kairos's never fire.
    expect(await runs(agents.id)).toHaveLength(1);
  });

  it("fires on a push with the project's repository link", async () => {
    const automation = await create(
      { event: 'proxenos.git.pushed' },
      {
        agentId: AGENT,
        title: 'Check {{after}}',
        instructions: 'Read what changed on {{repository}}@{{branch}}.',
      },
    );
    const push = (fromAetherOs: boolean): DomainEvent => ({
      eventId: uuidv7(),
      eventType: 'git.pushed',
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload: {
        webhookDeliveryId: uuidv7(),
        deliveryId: 'delivery-1',
        repositoryId: uuidv7(),
        repository: 'acme/app',
        projectIds: [projectId],
        links: [{ projectId, linkId: LINK }],
        branch: 'main',
        before: 'aaa',
        after: 'bbb',
        fromAetherOs,
      },
    });
    const inbox = app.get(EventInbox);
    await inbox.receive('proxenos', push(true));
    await inbox.receive('proxenos', push(false));

    expect(await runs(automation.id)).toHaveLength(1);
    const [command] = await outbox('hephaestus.commands');
    expect(command.payload.task).toMatchObject({
      title: 'Check bbb',
      description: 'Read what changed on acme/app@main.',
      repository: { linkId: LINK },
    });
  });

  it("fires on Kriterion's evaluations, comparing numbers as text", async () => {
    const automation = await create(
      {
        event: 'kriterion.evaluation.completed',
        when: { not: { field: 'summary.passRate', equals: 1 } },
      },
      {
        agentId: AGENT,
        title: 'Look into {{evaluation.id}}',
        instructions: 'Pass rate {{summary.passRate}}.',
      },
    );
    const completed = (passRate: number | null): DomainEvent => ({
      eventId: uuidv7(),
      eventType: 'evaluation.completed',
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 3,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: {
        evaluationId: uuidv7(),
        suiteId: uuidv7(),
        suiteVersionId: uuidv7(),
        agentId: AGENT,
        agentVersionId: uuidv7(),
        summary: {
          results: 4,
          succeeded: 3,
          failed: 1,
          cancelled: 0,
          rejected: 0,
          awaitingReview: 0,
          passRate,
          firstRoundPassRate: null,
          meanRounds: null,
          meanJudgeScore: null,
        },
      },
    });
    const inbox = app.get(EventInbox);
    await inbox.receive('kriterion', completed(1));
    await inbox.receive('kriterion', completed(0.75));

    expect(await runs(automation.id)).toHaveLength(1);
    const [command] = await outbox('hephaestus.commands');
    expect(command.payload.task).toMatchObject({
      description: 'Pass rate 0.75.',
    });
  });
});
