import { ServiceUnavailableException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { ProblemException } from '@kriterion/core';
import { JudgeModelRefusedError } from '@kriterion/judgements';

import { asMember, asTask, createApp } from './app.js';
import type { FakeJudge } from './fake-judge.js';
import { outboxEvents } from './outbox.js';

describe('Judgements (e2e)', () => {
  let app: INestApplication<App>;
  let judge: FakeJudge;
  const organizationId = uuidv7();
  const projectId = uuidv7();
  const taskId = uuidv7();
  const executionId = uuidv7();
  const judgements = `/v1/organizations/${organizationId}/projects/${projectId}/judgements`;

  beforeEach(async () => {
    ({ app, judge } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  /** An evaluator with a published version (threshold 0.7); the version's ID. */
  async function publishedVersion(publish = true): Promise<string> {
    const admin = await asMember(app, organizationId, ['admin']);
    const base = `/v1/organizations/${organizationId}/evaluators`;
    const evaluator = await admin
      .post(base)
      .send({ name: 'Root cause' })
      .expect(201);
    const version = await admin
      .post(`${base}/${evaluator.body.id}/versions`)
      .send({
        rubric: 'Score how well the root cause is explained.',
        model: { provider: 'anthropic', model: 'claude-test' },
      })
      .expect(201);
    if (publish) {
      await admin
        .post(
          `${base}/${evaluator.body.id}/versions/${version.body.id}/publish`,
        )
        .expect(200);
    }
    return version.body.id as string;
  }

  const request = (evaluatorVersionId: string, threshold?: number) => ({
    evaluatorVersionId,
    executionId,
    round: 1,
    criterion: { key: 'explains', description: 'Explains the root cause.' },
    ...(threshold === undefined ? {} : { threshold }),
    subjects: [{ kind: 'text', title: 'Summary', content: 'It was a race.' }],
  });

  it("judges with the version's rubric and model, with the task's token", async () => {
    const versionId = await publishedVersion();
    const { client, token } = await asTask(app, {
      organizationId,
      projectId,
      taskId,
    });
    const response = await client
      .post(judgements)
      .set('idempotency-key', `${executionId}:1:explains`)
      .send(request(versionId))
      .expect(201);
    expect(response.body).toMatchObject({
      organizationId,
      projectId,
      taskId,
      executionId,
      round: 1,
      criterionKey: 'explains',
      evaluatorVersionId: versionId,
      threshold: 0.7,
      score: 0.8,
      passed: true,
      reasoning: 'It explains the root cause.',
      model: { provider: 'anthropic', model: 'claude-test' },
      usage: { inputTokens: 120, outputTokens: 40 },
      createdBy: 'service-account-1',
    });
    expect(judge.calls).toEqual([
      expect.objectContaining({
        token,
        executionId,
        rubric: 'Score how well the root cause is explained.',
        model: { provider: 'anthropic', model: 'claude-test' },
      }),
    ]);
    const events = await outboxEvents(app);
    expect(events.at(-1)).toMatchObject({
      eventType: 'judgement.recorded',
      projectId,
      payload: { taskId, score: 0.8, passed: true, threshold: 0.7 },
    });

    // People with task:read read it.
    const person = await asMember(app, organizationId, ['member'], {
      [projectId]: 'viewer',
    });
    await person.get(`${judgements}/${response.body.id}`).expect(200);
  });

  it("fails below the criterion's threshold", async () => {
    const versionId = await publishedVersion();
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    const response = await client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId, 0.9))
      .expect(201);
    expect(response.body).toMatchObject({ threshold: 0.9, passed: false });
  });

  it('answers a repeated Idempotency-Key with the first judgement', async () => {
    const versionId = await publishedVersion();
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    const first = await client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(201);
    const again = await client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(200);
    expect(again.body.id).toBe(first.body.id);
    expect(judge.calls).toHaveLength(1);
    await client.post(judgements).send(request(versionId)).expect(400);
  });

  it('only takes task tokens', async () => {
    const versionId = await publishedVersion();
    const person = await asMember(app, organizationId, ['admin']);
    await person
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(403);
    // Another project than the task's.
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    await client
      .post(
        `/v1/organizations/${organizationId}/projects/${uuidv7()}/judgements`,
      )
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(404);
    // A viewer's account may not call models.
    const viewer = await asTask(app, {
      organizationId,
      projectId,
      taskId,
      role: 'viewer',
    });
    await viewer.client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(403);
    expect(judge.calls).toHaveLength(0);
  });

  it('refuses a draft or unknown version', async () => {
    const draft = await publishedVersion(false);
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    for (const versionId of [draft, uuidv7()]) {
      const refused = await client
        .post(judgements)
        .set('idempotency-key', versionId)
        .send(request(versionId))
        .expect(409);
      expect(refused.body.code).toBe('EVALUATOR_VERSION_NOT_USABLE');
    }
  });

  it("keeps judging with a version that's deprecated since", async () => {
    const versionId = await publishedVersion();
    const admin = await asMember(app, organizationId, ['admin']);
    const evaluators = await admin
      .get(`/v1/organizations/${organizationId}/evaluators`)
      .expect(200);
    const evaluatorId = evaluators.body.items[0].id as string;
    await admin
      .post(
        `/v1/organizations/${organizationId}/evaluators/${evaluatorId}/versions/${versionId}/deprecate`,
      )
      .expect(200);
    await admin
      .post(
        `/v1/organizations/${organizationId}/evaluators/${evaluatorId}/archive`,
      )
      .expect(200);
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    await client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send(request(versionId))
      .expect(201);
  });

  it("passes on Pylon's answers", async () => {
    const versionId = await publishedVersion();
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    const cases: [Error, number, string | undefined][] = [
      [
        new ProblemException(402, 'BUDGET_EXHAUSTED', 'No room.', {
          budget: { scope: 'task_tree', scopeId: taskId },
        }),
        402,
        'BUDGET_EXHAUSTED',
      ],
      [
        new ProblemException(403, 'MODEL_NOT_ALLOWED', 'Policy.'),
        403,
        'MODEL_NOT_ALLOWED',
      ],
      [new JudgeModelRefusedError('HTTP 404'), 409, 'JUDGE_MODEL_REFUSED'],
      [new ServiceUnavailableException('down'), 503, undefined],
    ];
    for (const [failure, status, code] of cases) {
      judge.failure = failure;
      const response = await client
        .post(judgements)
        .set('idempotency-key', `${status}`)
        .send(request(versionId))
        .expect(status);
      if (code) {
        expect(response.body.code).toBe(code);
      }
    }
    // Nothing kept: asking again judges.
    judge.failure = null;
    await client
      .post(judgements)
      .set('idempotency-key', '503')
      .send(request(versionId))
      .expect(201);
  });

  it('refuses subjects over 512 KiB together', async () => {
    const versionId = await publishedVersion();
    const { client } = await asTask(app, { organizationId, projectId, taskId });
    const content = 'x'.repeat(60_000);
    await client
      .post(judgements)
      .set('idempotency-key', 'k')
      .send({
        ...request(versionId),
        subjects: Array.from({ length: 10 }, (_, i) => ({
          kind: 'text',
          title: `${i}`,
          content,
        })),
      })
      .expect(400);
  });
});
