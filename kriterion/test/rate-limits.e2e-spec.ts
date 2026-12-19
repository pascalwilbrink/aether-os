import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, asTask, createApp } from './app.js';

// Low limits, set as a deployment would. Before the imports above run:
// the app's configuration is read when its module is first imported, and
// each test file has its own modules.
vi.hoisted(() => {
  // A day: windows start on the clock, so a minute could end mid-test.
  process.env.RATE_LIMITS =
    'judgements=2/86400,judgements.organization=5/86400,default=off';
});

describe('Rate limits (e2e)', () => {
  let app: INestApplication<App>;
  const organizationId = uuidv7();
  const projectId = uuidv7();

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it("limits judgements per caller and per organization, in Kriterion's database", async () => {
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
    await admin
      .post(`${base}/${evaluator.body.id}/versions/${version.body.id}/publish`)
      .expect(200);

    const { client } = await asTask(app, {
      organizationId,
      projectId,
      taskId: uuidv7(),
    });
    const executionId = uuidv7();
    const judge = (round: number) =>
      client
        .post(
          `/v1/organizations/${organizationId}/projects/${projectId}/judgements`,
        )
        .set('idempotency-key', `${executionId}:${round}:explains`)
        .send({
          evaluatorVersionId: version.body.id,
          executionId,
          round,
          criterion: {
            key: 'explains',
            description: 'Explains the root cause.',
          },
          subjects: [
            { kind: 'text', title: 'Summary', content: 'It was a race.' },
          ],
        });

    await judge(1).expect(201);
    await judge(2).expect(201);
    const refused = await judge(3).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    const rows: { key: string; count: number }[] = await app
      .get(DataSource)
      .query('SELECT key, count FROM rate_limit_windows ORDER BY key');
    expect(rows).toEqual([
      {
        key: `judgements.organization:organization:${organizationId}`,
        count: 2,
      },
      { key: 'judgements:principal:service-account-1', count: 2 },
    ]);
  });
});
