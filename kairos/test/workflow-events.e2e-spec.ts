import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { WorkflowRunner } from '@kairos/automations';
import { EventInbox, type DomainEvent } from '@kairos/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
const LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a4';
const OTHER_LINK = '0193a1b2-c3d4-7e5f-8a9b-0000000000a6';
const DAY = 24 * 3_600_000;

/** Waits up to a day for the pull request a person names to be merged, then announces it. */
const DEFINITION = {
  start: 'merged',
  steps: {
    merged: {
      type: 'event',
      event: 'proxenos.git.pull-request.updated',
      when: {
        all: [
          { field: 'pullRequest.number', equals: '{{trigger.input.pr}}' },
          { field: 'pullRequest.state', equals: 'merged' },
        ],
      },
      timeout: 'P1D',
      next: 'announce',
    },
    announce: {
      type: 'task',
      task: {
        agentId: AGENT,
        title: 'Announce {{steps.merged.pullRequest.url}}',
        instructions:
          'Merged at {{steps.merged.pullRequest.mergedAt}} ({{steps.merged.eventId}}).',
      },
    },
  },
};

type Step = {
  id: string;
  key: string;
  type: string;
  status: string;
  result: Record<string, string | null> | null;
  event: { name: string; when: unknown } | null;
  wakeAt: string | null;
};

type Run = {
  id: string;
  status: string;
  currentStep: string | null;
  failure: { code: string; stepKey: string | null } | null;
  version: number;
  steps: Step[];
};

describe('Workflows waiting for events (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let otherProjectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    otherProjectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
  });

  afterEach(async () => {
    await app.close();
  });

  const project = () => `/v1/organizations/${orgId}/projects/${projectId}`;
  const workflows = () => `${project()}/workflows`;

  const saveVersion = async (definition: object) => {
    const workflow = (
      await owner.post(workflows()).send({ name: 'After merge' }).expect(201)
    ).body as { id: string };
    return {
      workflowId: workflow.id,
      response: await owner
        .post(`${workflows()}/${workflow.id}/versions`)
        .send({ definition }),
    };
  };

  /** A published workflow started by hand with `inputs`; its run. */
  const started = async (
    definition: object = DEFINITION,
    inputs: Record<string, string> = { pr: '42' },
  ) => {
    const { workflowId, response } = await saveVersion(definition);
    expect(response.status).toBe(201);
    await owner
      .post(
        `${workflows()}/${workflowId}/versions/${(response.body as { id: string }).id}/publish`,
      )
      .expect(200);
    const run = (
      await owner
        .post(`${workflows()}/${workflowId}/runs`)
        .send({ inputs, serviceAccountId: SERVICE_ACCOUNT })
        .expect(201)
    ).body as Run;
    return { workflowId, run };
  };

  const read = async (workflowId: string, runId: string) =>
    (await owner.get(`${workflows()}/${workflowId}/runs/${runId}`).expect(200))
      .body as Run;

  const current = (run: Run) => run.steps[run.steps.length - 1];

  const pullRequest = (payload: Record<string, unknown> = {}): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'git.pull-request.updated',
    schemaVersion: 1,
    aggregateId: uuidv7(),
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId: null,
    actor: null,
    payload: {
      repositoryId: uuidv7(),
      repository: 'acme/api',
      projectIds: [projectId],
      links: [{ projectId, linkId: LINK }],
      number: 42,
      url: 'https://github.com/acme/api/pull/42',
      state: 'merged',
      branch: 'feature/csv',
      baseBranch: 'main',
      headSha: 'abc123',
      mergedAt: '2026-12-11T10:00:00.000Z',
      fromAetherOs: false,
      ...payload,
    },
  });

  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('proxenos', event);

  const commands = async () =>
    (
      (await app
        .get(DataSource)
        .query(
          'SELECT message FROM outbox WHERE exchange = $1 ORDER BY created_at, id',
          ['hephaestus.commands'],
        )) as { message: DomainEvent<Record<string, unknown>> }[]
    )
      .map((row) => row.message)
      .filter((command) => command.eventType === 'task.create');

  it('checks event steps when saving', async () => {
    const unknownEvent = await saveVersion({
      start: 'wait',
      steps: { wait: { type: 'event', event: 'polis.organization.suspended' } },
    });
    expect(unknownEvent.response.status).toBe(400);
    expect(unknownEvent.response.body.errors).toEqual([
      expect.objectContaining({ pointer: '/definition/steps/wait/event' }),
    ]);

    const badCondition = await saveVersion({
      start: 'wait',
      steps: {
        wait: {
          type: 'event',
          event: 'proxenos.git.pull-request.updated',
          when: {
            any: [
              { field: 'issue.number', equals: '1' },
              { field: 'pullRequest.number', in: ['{{trigger.nope}}'] },
            ],
          },
          timeout: 'PT10S',
          onTimeout: 'missing',
        },
      },
    });
    expect(badCondition.response.status).toBe(400);
    expect(
      (badCondition.response.body.errors as { pointer: string }[])
        .map((error) => error.pointer)
        .sort(),
    ).toEqual([
      '/definition/steps/wait/onTimeout',
      '/definition/steps/wait/timeout',
      '/definition/steps/wait/when/any/0/field',
      '/definition/steps/wait/when/any/1/in/0',
    ]);

    // The event's fields are the step's results.
    const reading = await saveVersion({
      start: 'wait',
      steps: {
        wait: { type: 'event', event: 'ergon.work-item.created', next: 'do' },
        do: {
          type: 'task',
          task: {
            agentId: AGENT,
            title: '{{steps.wait.workItem.title}} ({{steps.wait.nope}})',
            instructions: '{{steps.wait.eventId}}',
          },
        },
      },
    });
    expect(reading.response.status).toBe(400);
    expect(reading.response.body.errors).toEqual([
      expect.objectContaining({
        pointer: '/definition/steps/do/task/title',
        detail: expect.stringContaining('steps.wait.nope'),
      }),
    ]);
  });

  it('waits for the matching event, then goes on with its fields', async () => {
    const { workflowId, run } = await started();
    expect(run).toMatchObject({ status: 'running', currentStep: 'merged' });
    expect(current(run)).toMatchObject({
      key: 'merged',
      type: 'event',
      status: 'waiting',
      // The run's fields filled in when the step started.
      event: {
        name: 'proxenos.git.pull-request.updated',
        when: {
          all: [
            { field: 'pullRequest.number', equals: '42' },
            { field: 'pullRequest.state', equals: 'merged' },
          ],
        },
      },
    });
    expect(current(run).wakeAt).not.toBeNull();

    // Another pull request, one not merged yet, another project's: no.
    await deliver(pullRequest({ number: 43 }));
    await deliver(pullRequest({ state: 'open', mergedAt: null }));
    await deliver(
      pullRequest({
        links: [{ projectId: otherProjectId, linkId: OTHER_LINK }],
      }),
    );
    expect((await read(workflowId, run.id)).currentStep).toBe('merged');
    expect(await commands()).toEqual([]);

    const merged = pullRequest();
    await deliver(merged);
    // A redelivery, and a second matching event, change nothing.
    await deliver(merged);
    await deliver(pullRequest());

    const after = await read(workflowId, run.id);
    expect(after.currentStep).toBe('announce');
    expect(after.steps[0]).toMatchObject({
      status: 'completed',
      result: expect.objectContaining({
        outcome: 'received',
        eventId: merged.eventId,
        'pullRequest.number': '42',
        'pullRequest.url': 'https://github.com/acme/api/pull/42',
        repository: 'acme/api',
      }),
    });
    const sent = await commands();
    expect(sent).toHaveLength(1);
    expect(sent[0].payload.task).toMatchObject({
      title: 'Announce https://github.com/acme/api/pull/42',
      description: `Merged at 2026-12-11T10:00:00.000Z (${merged.eventId}).`,
    });
  });

  it('times out to onTimeout, or fails the run', async () => {
    const { workflowId, run } = await started();
    const wakeAt = new Date(current(run).wakeAt!);
    expect(wakeAt.getTime() - Date.now()).toBeGreaterThan(DAY - 60_000);
    const runner = app.get(WorkflowRunner);
    expect(await runner.tick(new Date(wakeAt.getTime() - 1000))).toBe(0);
    expect(await runner.tick(wakeAt)).toBe(1);
    const failed = await read(workflowId, run.id);
    expect(failed).toMatchObject({
      status: 'failed',
      failure: { code: 'EVENT_TIMED_OUT', stepKey: 'merged' },
    });
    expect(failed.steps[0].result).toEqual({
      outcome: 'timed_out',
      eventId: null,
    });
    // An event after the timeout finds nothing waiting.
    await deliver(pullRequest());
    expect(await commands()).toEqual([]);

    const withFallback = await started({
      start: 'merged',
      steps: {
        merged: { ...DEFINITION.steps.merged, onTimeout: 'remind' },
        announce: DEFINITION.steps.announce,
        remind: { type: 'end', outcome: 'succeeded' },
      },
    });
    await runner.tick(new Date(current(withFallback.run).wakeAt!));
    expect(
      await read(withFallback.workflowId, withFallback.run.id),
    ).toMatchObject({ status: 'succeeded', failure: null });
  });

  it('waits without a timeout until cancelled', async () => {
    const { workflowId, run } = await started({
      start: 'merged',
      steps: {
        merged: {
          type: 'event',
          event: 'proxenos.git.pull-request.updated',
        },
      },
    });
    expect(current(run).wakeAt).toBeNull();
    const cancelled = (
      await owner
        .post(`${workflows()}/${workflowId}/runs/${run.id}/cancel`)
        .set('If-Match', `"${run.version}"`)
        .expect(200)
    ).body as Run;
    expect(cancelled.status).toBe('cancelled');
    expect(current(cancelled).status).toBe('cancelled');
    await deliver(pullRequest());
    expect((await read(workflowId, run.id)).status).toBe('cancelled');
  });

  it('takes any event of its kind without a condition', async () => {
    const { workflowId, run } = await started({
      start: 'merged',
      steps: {
        merged: {
          type: 'event',
          event: 'proxenos.git.pull-request.updated',
        },
      },
    });
    // Aether-os's own pull requests too: a run waits for one event.
    await deliver(pullRequest({ state: 'open', fromAetherOs: true }));
    expect(await read(workflowId, run.id)).toMatchObject({
      status: 'succeeded',
      steps: [
        {
          result: expect.objectContaining({
            outcome: 'received',
            'pullRequest.state': 'open',
            fromAetherOs: 'true',
          }),
        },
      ],
    });
  });

  it('fires event triggers on pull requests, with their repository link', async () => {
    const automation = (
      await owner
        .post(`${project()}/automations`)
        .send({
          name: 'Review merged work',
          trigger: {
            type: 'event',
            event: 'proxenos.git.pull-request.updated',
            when: { field: 'pullRequest.state', equals: 'merged' },
          },
          action: {
            serviceAccountId: SERVICE_ACCOUNT,
            task: {
              agentId: AGENT,
              title: 'Review {{pullRequest.url}}',
              instructions: 'In {{repository}} on {{pullRequest.baseBranch}}.',
            },
          },
        })
        .expect(201)
    ).body as { id: string };
    // Aether-os's own pull request, an open one: no.
    await deliver(pullRequest({ fromAetherOs: true }));
    await deliver(pullRequest({ state: 'open' }));
    await deliver(pullRequest());
    const runs = (
      await owner
        .get(`${project()}/automations/${automation.id}/runs`)
        .expect(200)
    ).body.items as unknown[];
    expect(runs).toHaveLength(1);
    const sent = await commands();
    expect(sent).toHaveLength(1);
    expect(sent[0].payload.task).toMatchObject({
      title: 'Review https://github.com/acme/api/pull/42',
      description: 'In acme/api on main.',
      repository: { linkId: LINK },
    });
  });
});
