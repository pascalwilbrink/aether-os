import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@aether-os/krepis';

import { asMember, createApp, type Client } from './app.js';
import { outboxEvents } from './outbox.js';
import { publishedEvaluator, suiteCase } from './suites.js';

interface TaskCreate {
  eventId: string;
  payload: { task: { title: string; agentVersionId: string } };
}

describe('Evaluation comparisons (e2e)', () => {
  let app: INestApplication<App>;
  let admin: Client;
  // Kriterion's tables aren't emptied between tests: each has its own.
  let organizationId: string;
  let projectId: string;
  let baselineAgentVersionId: string;
  let candidateAgentVersionId: string;
  const agentId = uuidv7();
  const serviceAccountId = uuidv7();
  let key = 0;
  const comparisons = () =>
    `/v1/organizations/${organizationId}/projects/${projectId}/evaluation-comparisons`;
  const evaluations = () =>
    `/v1/organizations/${organizationId}/projects/${projectId}/evaluations`;

  beforeEach(async () => {
    ({ app } = await createApp());
    organizationId = uuidv7();
    projectId = uuidv7();
    baselineAgentVersionId = uuidv7();
    candidateAgentVersionId = uuidv7();
    admin = await asMember(app, organizationId, ['admin']);
  });

  afterEach(async () => {
    await app.close();
  });

  async function suite(cases: string[]): Promise<string> {
    const base = `/v1/organizations/${organizationId}/suites`;
    const suiteId = (await admin.post(base).send({ name: 'Bugs' }).expect(201))
      .body.id as string;
    const { evaluatorId } = await publishedEvaluator(admin, organizationId);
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
    return suiteId;
  }

  const start = (
    client: Client,
    body: Record<string, unknown>,
    idempotencyKey = `comparison-${++key}`,
  ) =>
    client
      .post(comparisons())
      .set('idempotency-key', idempotencyKey)
      .send({
        agentId,
        baselineAgentVersionId,
        candidateAgentVersionId,
        serviceAccountId,
        ...body,
      });

  /** This test's `task.create` commands, in the order they were sent. */
  const commands = async () =>
    (await outboxEvents(app)).filter(
      (event) =>
        event.eventType === 'task.create' &&
        [baselineAgentVersionId, candidateAgentVersionId].includes(
          (event as unknown as TaskCreate).payload.task.agentVersionId,
        ),
    ) as unknown as TaskCreate[];

  const published = async (eventType: string, comparisonId: string) =>
    (await outboxEvents(app)).filter(
      (event) =>
        event.eventType === eventType && event.aggregateId === comparisonId,
    );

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

  /** Every command's task created; their IDs by command. */
  async function createTasks(): Promise<Map<string, string>> {
    const tasks = new Map<string, string>();
    for (const command of await commands()) {
      const taskId = uuidv7();
      tasks.set(command.eventId, taskId);
      await fromHephaestus('task.created', {
        taskId,
        idempotencyKey: command.eventId,
        requestedBy: 'kriterion',
      });
    }
    return tasks;
  }

  async function finish(taskId: string, passed: boolean): Promise<void> {
    await fromHephaestus('task.verified', {
      taskId,
      executionId: uuidv7(),
      agentVersionId: baselineAgentVersionId,
      round: 1,
      passed,
      results: [],
    });
    await fromHephaestus(passed ? 'task.succeeded' : 'task.failed', {
      taskId,
      topLevelTaskId: taskId,
      requestedBy: 'kriterion',
      ...(passed
        ? { primaryArtifactId: uuidv7(), artifactIds: [] }
        : { failureReason: 'verification_failed' }),
    });
  }

  it('runs two versions side by side and judges the candidate case by case', async () => {
    const cases = ['1', '2', '3', '4', '5', '6'];
    const suiteId = await suite(cases);
    const viewer = await asMember(app, organizationId, ['member'], {
      [projectId]: 'viewer',
    });
    await start(viewer, { suiteId }).expect(403);
    const same = await start(admin, {
      suiteId,
      candidateAgentVersionId: baselineAgentVersionId,
    }).expect(400);
    expect(same.body.errors[0]).toMatchObject({
      pointer: '/candidateAgentVersionId',
    });

    const started = await start(
      admin,
      { suiteId, maxCostUsd: '3' },
      'compare-1',
    )
      .expect(201)
      .expect('location', new RegExp(`${comparisons()}/[0-9a-f-]{36}$`));
    expect(started.body).toMatchObject({
      suiteId,
      suiteVersion: 1,
      agentId,
      baselineAgentVersionId,
      candidateAgentVersionId,
      repetitions: 1,
      status: 'running',
      verdicts: null,
      maxCostUsd: '3',
      cancellation: null,
    });
    const comparisonId = started.body.id as string;
    expect(
      (await start(admin, { suiteId }, 'compare-1').expect(200)).body.id,
    ).toBe(comparisonId);

    // Two ordinary evaluations, half the cost limit each.
    const baseline = await admin
      .get(`${evaluations()}/${started.body.baselineEvaluationId}`)
      .expect(200);
    expect(baseline.body).toMatchObject({
      comparisonId,
      agentVersionId: baselineAgentVersionId,
      maxCostUsd: '1.5',
    });
    // Their tasks interleaved: each case's baseline, then its candidate.
    const sent = await commands();
    expect(
      sent.map((command) => [
        command.payload.task.title,
        command.payload.task.agentVersionId === baselineAgentVersionId
          ? 'baseline'
          : 'candidate',
      ]),
    ).toEqual(
      cases.flatMap((caseKey) => [
        [`Case ${caseKey}`, 'baseline'],
        [`Case ${caseKey}`, 'candidate'],
      ]),
    );
    expect(
      await published('evaluation-comparison.started', comparisonId),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          comparisonId,
          baselineEvaluationId: started.body.baselineEvaluationId,
          candidateEvaluationId: started.body.candidateEvaluationId,
        }),
      }),
    ]);

    // The baseline fails every case, the candidate passes every one.
    const tasks = await createTasks();
    for (const command of sent) {
      await finish(
        tasks.get(command.eventId)!,
        command.payload.task.agentVersionId === candidateAgentVersionId,
      );
    }

    const detail = await admin
      .get(`${comparisons()}/${comparisonId}`)
      .expect(200);
    expect(detail.body).toMatchObject({
      status: 'completed',
      baseline: { status: 'completed', summary: { passRate: 0 } },
      candidate: { status: 'completed', summary: { passRate: 1 } },
      verdicts: {
        cases: 6,
        passRate: {
          verdict: 'better',
          baseline: 0,
          candidate: 1,
          candidateWins: 6,
          baselineWins: 0,
          ties: 0,
        },
        firstRoundPassRate: { verdict: 'better' },
        meanRounds: { verdict: 'no_clear_difference', difference: 0 },
        meanJudgeScore: { verdict: 'too_few', cases: 0 },
      },
    });
    expect(detail.body.verdicts.passRate.pValue).toBeCloseTo(0.03125, 6);
    expect(detail.body.cases).toHaveLength(6);
    expect(detail.body.cases[0]).toEqual({
      caseKey: '1',
      baseline: {
        results: 1,
        finished: 1,
        passed: 0,
        verified: 1,
        firstRoundPassed: 0,
        meanRounds: 1,
        meanJudgeScore: null,
      },
      candidate: {
        results: 1,
        finished: 1,
        passed: 1,
        verified: 1,
        firstRoundPassed: 1,
        meanRounds: 1,
        meanJudgeScore: null,
      },
      passWinner: 'candidate',
    });
    expect(
      await published('evaluation-comparison.completed', comparisonId),
    ).toEqual([
      expect.objectContaining({
        aggregateVersion: 2,
        payload: expect.objectContaining({
          comparisonId,
          cases: 6,
          passRate: 'better',
          firstRoundPassRate: 'better',
          meanJudgeScore: 'too_few',
        }),
      }),
    ]);

    const list = await admin
      .get(`${comparisons()}?agentId=${agentId}`)
      .expect(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([
      comparisonId,
    ]);
    const refused = await admin
      .post(`${comparisons()}/${comparisonId}/cancel`)
      .expect(409);
    expect(refused.body.code).toBe('COMPARISON_COMPLETED');
  });

  it("holds out the cases made from a candidate's evidence", async () => {
    const base = `/v1/organizations/${organizationId}/suites`;
    const suiteId = (await admin.post(base).send({ name: 'Work' }).expect(201))
      .body.id as string;
    const [evidence, other] = [uuidv7(), uuidv7()];
    await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: [
          { ...suiteCase('a'), sourceTaskId: evidence },
          { ...suiteCase('b'), sourceTaskId: other },
          suiteCase('c'),
        ],
      })
      .expect(201);
    const started = await start(admin, {
      suiteId,
      heldOutTaskIds: [evidence],
    }).expect(201);
    expect(started.body.heldOutCaseKeys).toEqual(['a']);
    expect(
      (await commands()).map((command) => command.payload.task.title),
    ).toEqual(['Case b', 'Case b', 'Case c', 'Case c']);
    const read = await admin
      .get(`${comparisons()}/${started.body.id}`)
      .expect(200);
    expect(read.body.heldOutCaseKeys).toEqual(['a']);

    const all = await start(admin, {
      suiteId,
      heldOutTaskIds: [evidence, other, uuidv7()],
    }).expect(201);
    expect(all.body.heldOutCaseKeys).toEqual(['a', 'b']);
  });

  it('cancels both sides together, from the comparison or either evaluation', async () => {
    const suiteId = await suite(['a', 'b']);
    const first = (await start(admin, { suiteId }).expect(201)).body;
    await createTasks();

    await admin.post(`${comparisons()}/${uuidv7()}/cancel`).expect(404);
    const cancelled = await admin
      .post(`${comparisons()}/${first.id}/cancel`)
      .expect(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancellation: { reason: 'requested', cancelledBy: 'user-1' },
    });
    for (const evaluationId of [
      first.baselineEvaluationId,
      first.candidateEvaluationId,
    ]) {
      const side = await admin
        .get(`${evaluations()}/${evaluationId}`)
        .expect(200);
      expect(side.body).toMatchObject({ status: 'cancelled' });
    }
    // All four tasks are cancelled, once.
    expect(
      (await outboxEvents(app)).filter(
        (event) => event.eventType === 'task.cancel',
      ).length,
    ).toBeGreaterThanOrEqual(4);
    expect(
      await published('evaluation-comparison.cancelled', first.id),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          reason: 'requested',
          cancelledBy: 'user-1',
        }),
      }),
    ]);
    await admin.post(`${comparisons()}/${first.id}/cancel`).expect(200);
    expect(
      await published('evaluation-comparison.cancelled', first.id),
    ).toHaveLength(1);

    // Cancelling the candidate's evaluation stops the comparison and the baseline.
    const second = (await start(admin, { suiteId }).expect(201)).body;
    await admin
      .post(`${evaluations()}/${second.candidateEvaluationId}/cancel`)
      .expect(200);
    const after = await admin.get(`${comparisons()}/${second.id}`).expect(200);
    expect(after.body).toMatchObject({
      status: 'cancelled',
      verdicts: null,
      baseline: { status: 'cancelled' },
      candidate: { status: 'cancelled' },
    });
  });

  it("starts a comparison from a platform service's command, and answers once per command", async () => {
    const suiteId = await suite(['a', 'b']);
    const command = (payload: Record<string, unknown>, eventId = uuidv7()) =>
      ({
        eventId,
        eventType: 'evaluation-comparison.create',
        schemaVersion: 1,
        aggregateId: eventId,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId,
        projectId,
        actor: { sub: 'agora', sub_type: 'service' },
        payload,
      }) as DomainEvent;
    const deliver = (event: DomainEvent) =>
      app.get(EventInbox).receive('commands', event);
    const answers = async (eventType: string, idempotencyKey: string) =>
      (await outboxEvents(app)).filter(
        (event) =>
          event.eventType === eventType &&
          (event.payload as { idempotencyKey?: string }).idempotencyKey ===
            idempotencyKey,
      );

    const first = command({
      suiteId,
      agentId,
      baselineAgentVersionId,
      candidateAgentVersionId,
      serviceAccountId,
      repetitions: 1,
    });
    await deliver(first);
    const [started] = await answers(
      'evaluation-comparison.started',
      first.eventId,
    );
    expect(started).toMatchObject({
      payload: { candidateAgentVersionId, suiteId, agentId },
    });
    const comparisonId = (started.payload as { comparisonId: string })
      .comparisonId;
    const read = await admin
      .get(`${comparisons()}/${comparisonId}`)
      .expect(200);
    expect(read.body).toMatchObject({ status: 'running', createdBy: 'agora' });
    expect(await commands()).toHaveLength(4);

    // The same command again (a new delivery, the same eventId) starts nothing new.
    await deliver({ ...first, eventId: first.eventId });
    await deliver(
      command(
        {
          suiteId,
          agentId,
          baselineAgentVersionId,
          candidateAgentVersionId,
          serviceAccountId,
        },
        first.eventId,
      ),
    );
    expect(await commands()).toHaveLength(4);

    // One that can't become a comparison is answered, not retried.
    const same = command({
      suiteId,
      agentId,
      baselineAgentVersionId,
      candidateAgentVersionId: baselineAgentVersionId,
      serviceAccountId,
    });
    await deliver(same);
    expect(
      await answers('evaluation-comparison.create-rejected', same.eventId),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          code: 'VALIDATION_FAILED',
          suiteId,
        }),
      }),
    ]);
    const fromAPerson = {
      ...command({
        suiteId,
        agentId,
        baselineAgentVersionId,
        candidateAgentVersionId,
        serviceAccountId,
      }),
      actor: { sub: 'user-1', sub_type: 'user' },
    } as DomainEvent;
    await deliver(fromAPerson);
    expect(
      await answers(
        'evaluation-comparison.create-rejected',
        fromAPerson.eventId,
      ),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ code: 'FORBIDDEN' }),
      }),
    ]);
  });
});
