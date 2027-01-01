import type { INestApplication } from '@nestjs/common';
import amqp from 'amqplib';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inject } from 'vitest';

import { EventInbox, type DomainEvent } from '@hephaestus/core';

import { createApp } from './app.js';
import { asMember, type Client } from './auth.js';
import type { FakePolis } from './fake-polis.js';
import {
  closeTrial,
  createAgent,
  deliverAgoraEvent,
  openTrial,
  publishedAgent,
} from './agora.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-0000000000bb';
const versionBody = {
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: [],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
};

describe('task.create commands (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let agentId: string;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    const published = await publishedAgent(app, orgId, versionBody);
    agentId = published.agentId;
  });

  afterEach(async () => {
    await app.close();
  });

  /** A command as Kairos sends it. */
  const command = (
    payload: Record<string, unknown>,
    overrides: Partial<DomainEvent> = {},
  ): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'task.create',
    schemaVersion: 1,
    aggregateId: uuidv7(),
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: { sub: 'kairos', sub_type: 'service' },
    payload: { automationId: AUTOMATION, ...payload },
    ...overrides,
  });

  const task = (extra: Record<string, unknown> = {}) => ({
    task: {
      title: 'Fix issue #12',
      instructions: 'Uppercase emails cannot sign in.',
      agentId,
      serviceAccountId: SERVICE_ACCOUNT,
      ...extra,
    },
  });

  /** Delivers a command as the consumer does: through the inbox. */
  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('commands', event);

  const published = async (eventType: string) =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message->'payload' AS payload, message->'actor' AS actor FROM outbox WHERE routing_key = $1 ORDER BY created_at`,
          [eventType],
        )) as {
        payload: Record<string, unknown>;
        actor: Record<string, unknown>;
      }[]
    ).map((row) => ({ ...row.payload, actor: row.actor }));

  const tasks = async () =>
    (
      await owner
        .get(`/v1/organizations/${orgId}/projects/${projectId}/tasks`)
        .expect(200)
    ).body.items as Record<string, unknown>[];

  it('creates a task once per command, announcing it again when resent', async () => {
    const sent = command(task());
    await deliver(sent);

    const [created] = await tasks();
    expect(created).toMatchObject({
      title: 'Fix issue #12',
      agentId,
      serviceAccountId: SERVICE_ACCOUNT,
      requestedBy: 'kairos',
      status: 'queued',
    });
    expect(await published('task.created')).toEqual([
      expect.objectContaining({
        taskId: created.id,
        idempotencyKey: sent.eventId,
        actor: { sub: 'kairos', sub_type: 'service' },
      }),
    ]);
    // Sent again (Kairos never heard back): the same task, announced again.
    await expect(deliver(sent)).resolves.toBe(false);
    await deliver(command(task(), { eventId: sent.eventId }));
    expect(await tasks()).toHaveLength(1);
    expect(
      (await published('task.created')).map((event) => event.taskId),
    ).toEqual([created.id, created.id, created.id]);
  });

  it('keeps the work context of an Ergon work item', async () => {
    const workContext = {
      workItemId: uuidv7(),
      organizationId: orgId,
      agentId,
      departmentId: uuidv7(),
    };
    const sent = command(task({ workContext }));
    await deliver(sent);
    const [created] = await tasks();
    expect(created.workContext).toEqual({ ...workContext, teamId: null });
    expect(await published('task.created')).toEqual([
      expect.objectContaining({
        taskId: created.id,
        workContext: { ...workContext, teamId: null },
      }),
    ]);

    // Another organization's work, or another agent's, is refused.
    for (const wrong of [
      { ...workContext, organizationId: uuidv7() },
      { ...workContext, agentId: uuidv7() },
    ]) {
      await deliver(command(task({ workContext: wrong })));
    }
    expect(
      (await published('task.create-rejected')).map((event) => event.code),
    ).toEqual(['TASK_FIELDS_INVALID', 'TASK_FIELDS_INVALID']);
    // Tasks without work have none.
    await deliver(command(task({ title: 'Other' })));
    expect((await tasks()).find((t) => t.title === 'Other')?.workContext).toBe(
      null,
    );
  });

  it('creates a task from a template', async () => {
    const template = (
      await owner
        .post(`/v1/organizations/${orgId}/task-templates`)
        .send({
          name: 'Fix a bug',
          description: '',
          title: 'Fix {{issue}}',
          instructions: 'Fix the bug described in {{issue}}.',
          agentId,
          inputs: [{ name: 'issue', description: 'The issue' }],
        })
        .expect(201)
    ).body;

    await deliver(
      command({
        template: {
          templateId: template.id,
          inputs: { issue: '#12' },
          serviceAccountId: SERVICE_ACCOUNT,
        },
      }),
    );

    expect(await tasks()).toMatchObject([
      {
        title: 'Fix #12',
        taskTemplateId: template.id,
        taskTemplateVersion: 1,
      },
    ]);
  });

  it('creates a task from a predefined plan (Kairos’s automation templates)', async () => {
    await deliver(
      command({
        planned: {
          task: task().task,
          plan: {
            summary: 'One thing, then another.',
            entries: [
              { key: 'one', title: 'One', description: 'First.' },
              {
                key: 'two',
                title: 'Two',
                description: 'Then.',
                dependsOn: ['one'],
              },
            ],
          },
        },
      }),
    );
    const all = await tasks();
    const top = all.find((created) => created.parentTaskId === null)!;
    expect(top).toMatchObject({
      status: 'waiting',
      plan: { predefined: true },
    });
    expect(
      all.filter((created) => created.parentTaskId === top.id),
    ).toHaveLength(2);

    await deliver(
      command({
        planned: {
          task: task().task,
          plan: {
            summary: 'Broken.',
            entries: [
              {
                key: 'one',
                title: 'One',
                description: 'First.',
                dependsOn: ['missing'],
              },
            ],
          },
        },
      }),
    );
    expect(
      (await published('task.create-rejected')).map((event) => event.code),
    ).toEqual(['TASK_PLAN_INVALID']);
  });

  it("pins a draft whose trial is open for platform services' tasks only (Kriterion's evaluations)", async () => {
    const draft = await openTrial(app, orgId, agentId, {
      ...versionBody,
      aggregateVersion: 3,
    });
    const tasksUrl = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;
    // People can't pin it, even an owner.
    const refused = await owner
      .post(tasksUrl)
      .set('idempotency-key', 'by-a-person')
      .send({ ...task({ agentVersionId: draft }).task })
      .expect(409);
    expect(refused.body.code).toBe('AGENT_VERSION_INVALID');

    const evaluation = command(task({ agentVersionId: draft }), {
      actor: { sub: 'kriterion', sub_type: 'service' },
    });
    await deliver(evaluation);
    const [created] = await tasks();
    expect(created).toMatchObject({
      agentVersionId: draft,
      requestedBy: 'kriterion',
    });

    // A version the copy hasn't got yet is tried again, not refused: Agora
    // opens trials just before Kriterion's tasks name them.
    await expect(
      deliver(
        command(task({ agentVersionId: uuidv7() }), {
          actor: { sub: 'kriterion', sub_type: 'service' },
        }),
      ),
    ).rejects.toThrow("isn't in Hephaestus's copy yet");

    // Closed, it's pinned no more; a late opening doesn't open it again.
    await closeTrial(app, orgId, agentId, draft, 4);
    await deliverAgoraEvent(app, {
      eventType: 'agent-version.trial-opened',
      aggregateId: agentId,
      aggregateVersion: 3,
      organizationId: orgId,
      payload: {
        agentId,
        agentVersionId: draft,
        policySetVersionId: null,
        version: {
          ...versionBody,
          id: draft,
          agentId,
          organizationId: orgId,
          version: 2,
          status: 'draft',
          createdBy: 'user-1',
          createdAt: new Date().toISOString(),
          publishedAt: null,
        },
      },
    });
    await deliver(
      command(task({ agentVersionId: draft }), {
        actor: { sub: 'kriterion', sub_type: 'service' },
      }),
    );
    expect(
      (await published('task.create-rejected')).map((event) => event.code),
    ).toEqual(['AGENT_VERSION_INVALID']);

    // Published, it's an ordinary version: anyone's tasks pin it.
    await deliverAgoraEvent(app, {
      eventType: 'agent-version.published',
      aggregateId: agentId,
      aggregateVersion: 5,
      organizationId: orgId,
      payload: {
        agentId,
        agentVersionId: draft,
        policySetVersionId: null,
        previousVersionId: null,
        version: {
          ...versionBody,
          id: draft,
          agentId,
          organizationId: orgId,
          version: 2,
          status: 'published',
          createdBy: 'user-1',
          createdAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
        },
      },
    });
    const pinned = await owner
      .post(tasksUrl)
      .set('idempotency-key', 'after-publishing')
      .send({ ...task().task })
      .expect(201);
    expect(pinned.body.agentVersionId).toBe(draft);
  });

  it('answers commands that can never succeed with task.create-rejected', async () => {
    const unpublished = await createAgent(app, orgId, { name: 'Draft' });
    const sent = [
      command(task({ agentId: unpublished })),
      command(task({ title: '' })),
      command({ ...task(), template: { templateId: uuidv7() } }),
      command(task(), { actor: { sub: 'user-1', sub_type: 'user' } }),
      command(task(), { projectId: polis.project(polis.organization()) }),
      // A budget is set with the caller's token in Pylon: commands have none.
      command(task({ budgetUsd: '2' })),
    ];
    for (const event of sent) {
      await deliver(event);
    }

    expect(await tasks()).toEqual([]);
    expect(
      (await published('task.create-rejected')).map(
        ({ idempotencyKey, automationId, code }) => ({
          idempotencyKey,
          automationId,
          code,
        }),
      ),
    ).toEqual(
      [
        'AGENT_NOT_PUBLISHED',
        'VALIDATION_FAILED',
        'VALIDATION_FAILED',
        'FORBIDDEN',
        'NOT_FOUND',
        'TASK_BUDGET_INVALID',
      ].map((code, index) => ({
        idempotencyKey: sent[index].eventId,
        automationId: AUTOMATION,
        code,
      })),
    );
  });

  it('answers a skipped concurrency key with task.create-rejected', async () => {
    const withKey = () =>
      command(task({ concurrency: { key: 'acme/api#12', policy: 'skip' } }));
    await deliver(withKey());
    const second = withKey();
    await deliver(second);

    expect(await tasks()).toHaveLength(1);
    expect(await published('task.create-rejected')).toEqual([
      expect.objectContaining({
        idempotencyKey: second.eventId,
        code: 'TASK_CONCURRENCY_SKIPPED',
      }),
    ]);
  });

  it('cancels a task its sender created with task.cancel', async () => {
    await deliver(command(task()));
    await deliver(command(task({ title: 'Another' })));
    const [second, first] = await tasks();
    const cancel = (
      taskId: string,
      overrides: Partial<DomainEvent> = {},
    ): DomainEvent =>
      command(
        {},
        {
          eventType: 'task.cancel',
          payload: { taskId, reason: 'evaluation cancelled' },
          ...overrides,
        },
      );

    // Another service's, a user's, another project's or an unknown task:
    // dropped.
    await deliver(
      cancel(first.id as string, {
        actor: { sub: 'kriterion', sub_type: 'service' },
      }),
    );
    await deliver(
      cancel(first.id as string, {
        actor: { sub: 'kairos', sub_type: 'user' },
      }),
    );
    await deliver(
      cancel(first.id as string, { projectId: polis.project(orgId) }),
    );
    await deliver(cancel(uuidv7()));
    expect((await tasks()).map((each) => each.status)).toEqual([
      'queued',
      'queued',
    ]);
    expect(await published('task.cancelled')).toEqual([]);

    // Its own: cancelled once, announced once.
    await deliver(cancel(first.id as string));
    await deliver(cancel(first.id as string));
    expect((await tasks()).map((each) => [each.id, each.status])).toEqual([
      [second.id, 'queued'],
      [first.id, 'cancelled'],
    ]);
    expect(await published('task.cancelled')).toEqual([
      expect.objectContaining({ taskId: first.id }),
    ]);
  });

  it('takes commands from RabbitMQ (hephaestus.commands)', async () => {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    try {
      const channel = await connection.createChannel();
      const sent = command(task());
      channel.publish(
        'hephaestus.commands',
        'task.create',
        Buffer.from(JSON.stringify(sent)),
        {
          messageId: sent.eventId,
          type: 'task.create',
          contentType: 'application/json',
          persistent: true,
        },
      );

      const deadline = Date.now() + 10_000;
      while ((await tasks()).length === 0) {
        if (Date.now() > deadline) throw new Error('Timed out');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(await published('task.created')).toEqual([
        expect.objectContaining({ idempotencyKey: sent.eventId }),
      ]);
    } finally {
      await connection.close();
    }
  });
});
