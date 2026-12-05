import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asPerson, client, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import type { FakePylon } from './fake-pylon.js';
import { outboxEvents } from './outbox.js';
import { tokens } from './tokens.js';

describe('Onboarding (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let pylon: FakePylon;
  const OLGA = uuidv7();

  beforeEach(async () => {
    ({ app, polis, pylon } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('takes a person from no organization to a set-up one', async () => {
    const olga = await asPerson(app, OLGA);
    const started = await olga.post('/v1/onboardings').expect(201);
    const id = started.body.id as string;
    expect(started.headers.location).toBe(`/v1/onboardings/${id}`);
    expect(started.body).toMatchObject({
      userId: OLGA,
      status: 'in_progress',
      organizationId: null,
      nextStep: 'organization',
      version: 1,
    });
    // Starting again returns the one in progress.
    const again = await olga.post('/v1/onboardings').expect(200);
    expect(again.body.id).toBe(id);
    expect(again.headers.location).toBeUndefined();

    const organization = await olga
      .post(`/v1/onboardings/${id}/organization`)
      .send({ name: 'Acme', slug: 'acme' })
      .expect(200);
    const orgId = organization.body.organizationId as string;
    expect(polis.organizations[0]).toMatchObject({ id: orgId, owner: OLGA });

    // The next steps need a token for the organization.
    const refused = await olga
      .post(`/v1/onboardings/${id}/project`)
      .send({ name: 'Website', slug: 'website' })
      .expect(403);
    expect(refused.body).toMatchObject({
      code: 'ORGANIZATION_TOKEN_REQUIRED',
      organizationId: orgId,
    });

    const owner = await asPerson(app, OLGA, orgId);
    const structure = await owner
      .post(`/v1/onboardings/${id}/structure`)
      .send({
        departments: [{ key: 'eng', name: 'Engineering' }],
        teams: [{ key: 'web', name: 'Web team', departmentKeys: ['eng'] }],
      })
      .expect(200);
    expect(structure.body.steps.structure).toMatchObject({
      status: 'done',
      departments: [{ key: 'eng', slug: 'engineering' }],
      teams: [{ key: 'web', slug: 'web-team', departmentKeys: ['eng'] }],
    });
    const badKey = await owner
      .post(`/v1/onboardings/${id}/project`)
      .send({ name: 'Website', slug: 'website', departmentKey: 'nope' })
      .expect(400);
    expect(badKey.body.errors[0].pointer).toBe('/departmentKey');
    await owner
      .post(`/v1/onboardings/${id}/project`)
      .send({ name: 'Website', slug: 'website', departmentKey: 'eng' })
      .expect(200);

    const key = await owner
      .post(`/v1/onboardings/${id}/model-key`)
      .send({ provider: 'anthropic', apiKey: 'sk-ant-api03-secret' })
      .expect(200);
    expect(key.body.steps.modelKey).toEqual({
      status: 'done',
      provider: 'anthropic',
    });
    expect(pylon.keys.get(`${orgId}/anthropic`)?.apiKey).toBe(
      'sk-ant-api03-secret',
    );

    polis.signedUp.set('ada@example.com', uuidv7());
    const invited = await owner
      .post(`/v1/onboardings/${id}/invitations`)
      .send({
        invitations: [
          { name: 'Ada', email: 'ada@example.com', role: 'admin' },
          {
            name: 'Ben',
            email: 'ben@example.com',
            role: 'member',
            departmentKeys: ['eng'],
          },
        ],
      })
      .expect(200);
    expect(
      invited.body.steps.invitations.invitations.map(
        (i: { outcome: string }) => i.outcome,
      ),
    ).toEqual(['member', 'awaiting_sign_up']);

    const completed = await owner
      .post(`/v1/onboardings/${id}/complete`)
      .expect(200);
    expect(completed.body).toMatchObject({
      status: 'completed',
      nextStep: null,
    });

    const listed = await olga.get('/v1/onboardings').expect(200);
    expect(listed.body.items.map((o: { id: string }) => o.id)).toEqual([id]);

    const events = await outboxEvents(app);
    expect(events.map((e) => e.eventType)).toEqual([
      'onboarding.started',
      'onboarding.step-finished',
      'onboarding.step-finished',
      'onboarding.step-finished',
      'onboarding.step-finished',
      'onboarding.step-finished',
      'onboarding.completed',
    ]);
    expect(events.at(-1)).toMatchObject({
      aggregateId: id,
      organizationId: orgId,
    });
    // No secrets, names or addresses in the database or the events.
    const stored = JSON.stringify(events);
    expect(stored).not.toContain('sk-ant');
    expect(stored).not.toContain('ada@example.com');
  });

  it('keeps onboardings to the person, and to people', async () => {
    const olga = await asPerson(app, OLGA);
    const { body } = await olga.post('/v1/onboardings').expect(201);
    const mia = await asPerson(app, uuidv7());
    await mia.get(`/v1/onboardings/${body.id}`).expect(404);
    await mia.post(`/v1/onboardings/${body.id}/abandon`).expect(404);

    const serviceAccount = client(
      app,
      await tokens.user({ sub: uuidv7(), subType: 'service_account' }),
    );
    await serviceAccount.post('/v1/onboardings').expect(403);
    await request(app.getHttpServer()).post('/v1/onboardings').expect(401);
  });

  it('skips, refuses steps out of order and abandons', async () => {
    const olga = await asPerson(app, OLGA);
    const { body } = await olga.post('/v1/onboardings').expect(201);
    const early = await olga
      .post(`/v1/onboardings/${body.id}/steps/project/skip`)
      .expect(200);
    expect(early.body.steps.project.status).toBe('skipped');
    await olga
      .post(`/v1/onboardings/${body.id}/steps/organization/skip`)
      .expect(400);
    const notYet = await olga
      .post(`/v1/onboardings/${body.id}/complete`)
      .expect(409);
    expect(notYet.body.code).toBe('ORGANIZATION_REQUIRED');
    const abandoned = await olga
      .post(`/v1/onboardings/${body.id}/abandon`)
      .expect(200);
    expect(abandoned.body.status).toBe('abandoned');
    const closed = await olga
      .post(`/v1/onboardings/${body.id}/organization`)
      .send({ name: 'Acme', slug: 'acme' })
      .expect(409);
    expect(closed.body.code).toBe('ONBOARDING_CLOSED');
    await olga.post('/v1/onboardings').expect(201);
  });
});
