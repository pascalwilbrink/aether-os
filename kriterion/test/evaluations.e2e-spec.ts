import type { INestApplication } from '@nestjs/common';
import amqp from 'amqplib';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inject } from 'vitest';

import { EventInbox, OutboxRelay, type DomainEvent } from '@aether-os/krepis';

import { asMember, asTask, createApp, type Client } from './app.js';
import { outboxEvents } from './outbox.js';
import { publishedEvaluator, suiteCase } from './suites.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Evaluations (e2e)', () => {
  let app: INestApplication<App>;
  let admin: Client;
  const organizationId = uuidv7();
  const projectId = uuidv7();
  const agentId = uuidv7();
  const agentVersionId = uuidv7();
  const serviceAccountId = uuidv7();
  const evaluations = `/v1/organizations/${organizationId}/projects/${projectId}/evaluations`;
  let key = 0;

  beforeEach(async () => {
    ({ app } = await createApp());
    admin = await asMember(app, organizationId, ['admin']);
  });

  afterEach(async () => {
    await app.close();
  });

  /** A suite with a version of these cases; its ID and the evaluator's version. */
  async function suite(
    cases: string[] = ['a', 'b'],
  ): Promise<{ suiteId: string; evaluatorVersionId: string }> {
    const base = `/v1/organizations/${organizationId}/suites`;
    const suiteId = (await admin.post(base).send({ name: 'Bugs' }).expect(201))
      .body.id as string;
    const { evaluatorId, versionId } = await publishedEvaluator(
      admin,
      organizationId,
    );
    await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: cases.map((caseKey) =>
          suiteCase(caseKey, [
            { type: 'artifact', primaryKind: 'text' },
            { type: 'judge', evaluatorId },
          ]),
        ),
      })
      .expect(201);
    return { suiteId, evaluatorVersionId: versionId };
  }

  const start = (
    client: Client,
    body: Record<string, unknown>,
    idempotencyKey = `key-${++key}`,
  ) =>
    client
      .post(evaluations)
      .set('idempotency-key', idempotencyKey)
      .send({
        agentId,
        agentVersionId,
        serviceAccountId,
        ...body,
      });

  const commands = async () =>
    (await outboxEvents(app)).filter(
      (event) => event.eventType === 'task.create',
    );

  /** Hephaestus's event, as its consumer would hand it to Kriterion's inbox. */
  async function fromHephaestus(
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId,
      projectId,
      actor: null,
      payload,
    } as DomainEvent);
  }

  it('creates a task per case and repetition, and scores the run from their events', async () => {
    const { suiteId, evaluatorVersionId } = await suite();
    const viewer = await asMember(app, organizationId, ['member'], {
      [projectId]: 'viewer',
    });
    await start(viewer, { suiteId }).expect(403);
    await admin
      .post(evaluations)
      .send({ suiteId, agentId, agentVersionId, serviceAccountId })
      .expect(400);

    const started = await start(admin, { suiteId, repetitions: 2 }, 'run-1')
      .expect(201)
      .expect('location', new RegExp(`${evaluations}/[0-9a-f-]{36}$`));
    expect(started.body).toMatchObject({
      suiteId,
      suiteVersion: 1,
      agentId,
      agentVersionId,
      serviceAccountId,
      repetitions: 2,
      status: 'running',
      completedAt: null,
      summary: { results: 4, succeeded: 0, passRate: 0 },
    });
    const evaluationId = started.body.id as string;
    const again = await start(
      admin,
      { suiteId, repetitions: 2 },
      'run-1',
    ).expect(200);
    expect(again.body.id).toBe(evaluationId);

    const sent = await commands();
    expect(sent).toHaveLength(4);
    expect(sent[0]).toMatchObject({
      organizationId,
      projectId,
      actor: { sub: 'kriterion', sub_type: 'service' },
      payload: {
        task: {
          title: 'Case a',
          agentId,
          agentVersionId,
          serviceAccountId,
          acceptanceCriteria: [
            { key: 'c1' },
            { key: 'c2', check: { type: 'judge', evaluatorVersionId } },
          ],
        },
      },
    });
    expect(
      (await outboxEvents(app)).some(
        (event) =>
          event.eventType === 'evaluation.started' &&
          (event.payload as { tasks: number }).tasks === 4,
      ),
    ).toBe(true);

    const results = await admin
      .get(`${evaluations}/${evaluationId}/results`)
      .expect(200);
    expect(
      results.body.items.map(
        (r: { caseKey: string; repetition: number; status: string }) => [
          r.caseKey,
          r.repetition,
          r.status,
        ],
      ),
    ).toEqual([
      ['a', 1, 'pending'],
      ['a', 2, 'pending'],
      ['b', 1, 'pending'],
      ['b', 2, 'pending'],
    ]);
    expect(results.body.items.map((r: { id: string }) => r.id)).toEqual(
      sent.map((command) => command.eventId),
    );

    // Hephaestus answers: three tasks created, one refused.
    const taskIds = [uuidv7(), uuidv7(), uuidv7()];
    for (const [index, taskId] of taskIds.entries()) {
      await fromHephaestus('task.created', {
        taskId,
        idempotencyKey: sent[index].eventId,
        requestedBy: 'kriterion',
      });
    }
    await fromHephaestus('task.create-rejected', {
      idempotencyKey: sent[3].eventId,
      automationId: null,
      code: 'AGENT_VERSION_INVALID',
      message: 'No such version.',
    });

    // a#1 passes at once; a#2 on its second round; b#1 fails.
    await fromHephaestus('task.verified', {
      taskId: taskIds[0],
      executionId: uuidv7(),
      agentVersionId,
      round: 1,
      passed: true,
      results: [],
    });
    await fromHephaestus('task.verified', {
      taskId: taskIds[1],
      executionId: uuidv7(),
      agentVersionId,
      round: 1,
      passed: false,
      results: [],
    });
    await fromHephaestus('task.verified', {
      taskId: taskIds[1],
      executionId: uuidv7(),
      agentVersionId,
      round: 2,
      passed: true,
      results: [],
    });
    // The judges of a#1: an earlier round's score is replaced by the latest.
    const { client: task } = await asTask(app, {
      organizationId,
      projectId,
      taskId: taskIds[0],
    });
    const judge = (round: number) =>
      task
        .post(
          `/v1/organizations/${organizationId}/projects/${projectId}/judgements`,
        )
        .set('idempotency-key', `j-${round}`)
        .send({
          evaluatorVersionId,
          executionId: uuidv7(),
          round,
          criterion: { key: 'c2', description: 'It holds.' },
          subjects: [],
        })
        .expect(201);
    await judge(1);
    await judge(2);

    await fromHephaestus('task.succeeded', {
      taskId: taskIds[0],
      topLevelTaskId: taskIds[0],
      requestedBy: 'kriterion',
      primaryArtifactId: uuidv7(),
      artifactIds: [],
    });
    await fromHephaestus('task.awaiting-review', {
      taskId: taskIds[1],
      topLevelTaskId: taskIds[1],
      requestedBy: 'kriterion',
      draftArtifactIds: [],
      round: 1,
    });
    let evaluation = (
      await admin.get(`${evaluations}/${evaluationId}`).expect(200)
    ).body;
    expect(evaluation.status).toBe('running');

    await fromHephaestus('task.failed', {
      taskId: taskIds[2],
      topLevelTaskId: taskIds[2],
      requestedBy: 'kriterion',
      failureReason: 'verification_failed',
    });
    // Later events about a finished result change nothing.
    await fromHephaestus('task.succeeded', {
      taskId: taskIds[2],
      topLevelTaskId: taskIds[2],
      requestedBy: 'kriterion',
      primaryArtifactId: uuidv7(),
      artifactIds: [],
    });

    evaluation = (await admin.get(`${evaluations}/${evaluationId}`).expect(200))
      .body;
    expect(evaluation.status).toBe('completed');
    expect(evaluation.completedAt).not.toBeNull();
    expect(evaluation.summary).toEqual({
      results: 4,
      succeeded: 1,
      failed: 1,
      cancelled: 0,
      rejected: 1,
      awaitingReview: 1,
      passRate: 0.5,
      firstRoundPassRate: 0.5,
      meanRounds: 1.5,
      meanJudgeScore: 0.8,
    });
    const final = (
      await admin.get(`${evaluations}/${evaluationId}/results`).expect(200)
    ).body.items;
    expect(final[0]).toMatchObject({
      status: 'succeeded',
      taskId: taskIds[0],
      rounds: 1,
      firstRoundPassed: true,
      judgeScore: 0.8,
    });
    expect(final[1]).toMatchObject({
      status: 'awaiting_review',
      rounds: 2,
      firstRoundPassed: false,
      judgeScore: null,
    });
    expect(final[2]).toMatchObject({
      status: 'failed',
      failureReason: 'verification_failed',
      rounds: 0,
    });
    expect(final[3]).toMatchObject({
      status: 'rejected',
      taskId: null,
      rejection: { code: 'AGENT_VERSION_INVALID', message: 'No such version.' },
    });

    const completed = (await outboxEvents(app)).filter(
      (event) => event.eventType === 'evaluation.completed',
    );
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      aggregateId: evaluationId,
      aggregateVersion: 2,
      projectId,
      payload: { evaluationId, agentVersionId, summary: evaluation.summary },
    });

    const listed = await admin
      .get(`${evaluations}?suiteId=${suiteId}`)
      .expect(200);
    expect(listed.body.items.map((e: { id: string }) => e.id)).toEqual([
      evaluationId,
    ]);
    expect(
      (await admin.get(`${evaluations}?agentId=${uuidv7()}`).expect(200)).body
        .items,
    ).toEqual([]);
    await admin
      .get(
        `/v1/organizations/${organizationId}/projects/${uuidv7()}/evaluations/${evaluationId}`,
      )
      .expect(404);
  });

  it("waits for a task it asked for, and ignores tasks it didn't", async () => {
    const { suiteId } = await suite(['a']);
    await start(admin, { suiteId }).expect(201);
    const [command] = await commands();
    const taskId = uuidv7();

    // Finished before Kriterion handled task.created: retried later.
    await expect(
      fromHephaestus('task.succeeded', {
        taskId,
        topLevelTaskId: taskId,
        requestedBy: 'kriterion',
        primaryArtifactId: uuidv7(),
        artifactIds: [],
      }),
    ).rejects.toThrow(/isn't known to an evaluation yet/);
    // Someone else's task.
    await fromHephaestus('task.succeeded', {
      taskId: uuidv7(),
      topLevelTaskId: uuidv7(),
      requestedBy: 'user-1',
      primaryArtifactId: uuidv7(),
      artifactIds: [],
    });

    await fromHephaestus('task.created', {
      taskId,
      idempotencyKey: command.eventId,
    });
    await fromHephaestus('task.cancelled', {
      taskId,
      topLevelTaskId: taskId,
      cancelledBy: 'user-1',
    });
    const [evaluation] = (await admin.get(evaluations).expect(200)).body.items;
    expect(evaluation).toMatchObject({
      status: 'completed',
      summary: { cancelled: 1, passRate: 0 },
    });
  });

  it('refuses what it cannot run', async () => {
    const { suiteId } = await suite(['a', 'b']);
    const tooLarge = await start(admin, {
      suiteId,
      suiteVersion: 1,
      repetitions: 5,
    });
    expect(tooLarge.status).toBe(201);
    const cases = Array.from({ length: 30 }, (_, index) => `c${index}`);
    const large = await suite(cases);
    const refused = await start(admin, {
      suiteId: large.suiteId,
      repetitions: 4,
    }).expect(409);
    expect(refused.body.code).toBe('EVALUATION_TOO_LARGE');
    await start(admin, { suiteId, suiteVersion: 2 }).expect(404);
    await start(admin, { suiteId: uuidv7() }).expect(404);

    const empty = (
      await admin
        .post(`/v1/organizations/${organizationId}/suites`)
        .send({ name: 'Empty' })
        .expect(201)
    ).body.id as string;
    expect((await start(admin, { suiteId: empty }).expect(409)).body.code).toBe(
      'SUITE_VERSION_INVALID',
    );
    await admin
      .post(`/v1/organizations/${organizationId}/suites/${suiteId}/archive`)
      .expect(200);
    expect((await start(admin, { suiteId }).expect(409)).body.code).toBe(
      'SUITE_ARCHIVED',
    );
    // The refused ones left nothing behind.
    expect(await commands()).toHaveLength(10);
  });

  it('sends its commands to Hephaestus and follows its events over RabbitMQ', async () => {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    try {
      const channel = await connection.createChannel();
      // Stands in for Hephaestus's command queue.
      const { queue } = await channel.assertQueue('', { exclusive: true });
      await channel.assertExchange('hephaestus.commands', 'direct', {
        durable: true,
      });
      await channel.bindQueue(queue, 'hephaestus.commands', 'task.create');
      await channel.purgeQueue('kriterion.hephaestus-events');

      const { suiteId } = await suite(['a']);
      const evaluationId = (await start(admin, { suiteId }).expect(201)).body
        .id as string;
      await app.get(OutboxRelay).relayBatch();
      let message: amqp.GetMessage | false = false;
      for (let tries = 0; tries < 50 && !message; tries++) {
        message = await channel.get(queue, { noAck: true });
        if (!message) await pause(100);
      }
      if (!message) throw new Error('No task.create command arrived');
      const command = JSON.parse(message.content.toString()) as DomainEvent;
      expect(command.eventType).toBe('task.create');

      const taskId = uuidv7();
      const publish = (eventType: string, payload: Record<string, unknown>) => {
        const eventId = uuidv7();
        channel.publish(
          'hephaestus.events',
          eventType,
          Buffer.from(
            JSON.stringify({
              eventId,
              eventType,
              schemaVersion: 1,
              aggregateId: taskId,
              aggregateVersion: 1,
              occurredAt: new Date().toISOString(),
              organizationId,
              projectId,
              actor: null,
              payload,
            }),
          ),
          {
            messageId: eventId,
            type: eventType,
            contentType: 'application/json',
            persistent: true,
          },
        );
      };
      publish('task.created', {
        taskId,
        idempotencyKey: command.eventId,
        requestedBy: 'kriterion',
      });
      await pause(300);
      publish('task.succeeded', {
        taskId,
        topLevelTaskId: taskId,
        requestedBy: 'kriterion',
        primaryArtifactId: uuidv7(),
        artifactIds: [],
      });

      let status = 'running';
      for (let tries = 0; tries < 100 && status !== 'completed'; tries++) {
        await pause(100);
        status = (await admin.get(`${evaluations}/${evaluationId}`).expect(200))
          .body.status as string;
      }
      expect(status).toBe('completed');
      const rows: unknown[] = await app
        .get(DataSource)
        .query('SELECT 1 FROM inbox WHERE source = $1', ['hephaestus']);
      expect(rows).toHaveLength(2);
    } finally {
      await connection.close();
    }
  });
});
