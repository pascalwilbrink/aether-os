import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asPerson, client, createApp } from './app.js';
import type { FakeKairos } from './fake-kairos.js';
import type { FakePlanGateway } from './fake-plan-gateway.js';
import type { FakePolis } from './fake-polis.js';
import type { FakeProxenos } from './fake-proxenos.js';
import type { FakePylon } from './fake-pylon.js';
import { outboxEvents } from './outbox.js';
import { tokens } from './tokens.js';

describe('Onboarding (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let pylon: FakePylon;
  let kairos: FakeKairos;
  let owners: FakePlanGateway;
  let proxenos: FakeProxenos;
  const OLGA = uuidv7();

  beforeEach(async () => {
    ({ app, polis, pylon, kairos, owners, proxenos } = await createApp());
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
    ).toEqual(['member', 'invited']);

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
      // The GitHub step, skipped when completing.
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

  it('makes the first project from a starter kit, resuming where it stopped', async () => {
    const olga = await asPerson(app, OLGA);
    const { id } = (await olga.post('/v1/onboardings').expect(201)).body as {
      id: string;
    };
    const orgId = (
      await olga
        .post(`/v1/onboardings/${id}/organization`)
        .send({ name: 'Acme', slug: 'acme' })
        .expect(200)
    ).body.organizationId as string;
    const owner = await asPerson(app, OLGA, orgId);

    // The agent kit: a skill, the agent pinning it by name, its automation.
    const kit = uuidv7();
    owners.kitSteps.set(kit, [
      {
        key: 'skill',
        origin: 'skill',
        service: 'agora',
        type: 'skill',
        request: {
          name: 'research-assistant-work-items',
          files: [{ path: 'SKILL.md', content: '---\nname: x\n---\n' }],
        },
        dependsOn: [],
        projectId: null,
      },
      {
        key: 'agent',
        origin: 'agent',
        service: 'agora',
        type: 'agent',
        request: {
          name: 'Research assistant',
          description: 'Finds what the project knows.',
          version: {
            instructions: 'Research.',
            skills: [
              { name: '$ref:steps.skill.name', version: '1', enabled: true },
            ],
          },
        },
        dependsOn: ['skill'],
        projectId: null,
      },
      {
        key: 'work',
        origin: 'work',
        service: 'kairos',
        type: 'automation',
        request: {
          name: 'Research assistant on assigned work',
          trigger: {
            type: 'ergon.work-assigned',
            agentId: '$ref:steps.agent.id',
          },
          action: {},
        },
        dependsOn: ['agent', 'project'],
        projectId: '$ref:steps.project.id',
      },
    ]);
    const body = {
      name: 'Research',
      slug: 'research',
      description: 'What we know',
      starterKit: {
        versionId: kit,
        parameters: { agentName: 'Research assistant', model: 'llama3' },
      },
    };
    owners.refuse('createAgentVersion', 'MODEL_NOT_IN_CATALOGUE', 400);
    const stopped = await owner
      .post(`/v1/onboardings/${id}/project`)
      .send(body)
      .expect(400);
    expect(stopped.body.code).toBe('MODEL_NOT_IN_CATALOGUE');
    const midway = (await owner.get(`/v1/onboardings/${id}`).expect(200)).body;
    expect(midway.steps.project.status).toBe('pending');

    // Again, with the parameters in another order: the same plan, resumed.
    const done = await owner
      .post(`/v1/onboardings/${id}/project`)
      .send({
        ...body,
        starterKit: {
          versionId: kit,
          parameters: { model: 'llama3', agentName: 'Research assistant' },
        },
      })
      .expect(200);
    const project = polis.groups.filter((g) => g.slug === 'research');
    expect(project).toHaveLength(1);
    expect(owners.madePlans.size).toBe(1);
    const [made] = [...owners.madePlans.values()].slice(-1);
    expect(made.body).toMatchObject({
      source: { versionId: kit },
      parameters: { agentName: 'Research assistant', model: 'llama3' },
      project: {
        name: 'Research',
        slug: 'research',
        description: 'What we know',
      },
    });
    expect(done.body.steps.project).toEqual({
      status: 'done',
      projectId: project[0].id,
      name: 'Research',
      slug: 'research',
      departmentKey: null,
      starterKit: {
        versionId: kit,
        planId: made.plan.id,
        planApplicationId: expect.any(String),
        serviceAccountId: null,
        setupTaskId: null,
        repositoryId: null,
      },
    });
    // No setup task: no service account.
    expect(owners.accounts).toEqual([]);
    expect(owners.skills).toHaveLength(1);
    expect(owners.agents).toHaveLength(1);
    expect(owners.versions).toEqual([
      expect.objectContaining({
        agentId: owners.agents[0].id,
        published: true,
        body: expect.objectContaining({
          skills: [
            {
              name: 'research-assistant-work-items',
              version: '1',
              enabled: true,
            },
          ],
        }),
      }),
    ]);
    expect(owners.automations).toEqual([
      expect.objectContaining({
        projectId: project[0].id,
        createdBy: OLGA,
        body: expect.objectContaining({
          trigger: {
            type: 'ergon.work-assigned',
            agentId: owners.agents[0].id,
          },
        }),
      }),
    ]);
    // The kit's automation starts its agent: the onboarding's isn't made.
    expect(kairos.automations).toEqual([]);
  });

  it('makes the first project from a kit that writes files, with a setup agent and account', async () => {
    const olga = await asPerson(app, OLGA);
    const { id } = (await olga.post('/v1/onboardings').expect(201)).body as {
      id: string;
    };
    const orgId = (
      await olga
        .post(`/v1/onboardings/${id}/organization`)
        .send({ name: 'Acme', slug: 'acme' })
        .expect(200)
    ).body.organizationId as string;
    const owner = await asPerson(app, OLGA, orgId);

    const kit = uuidv7();
    owners.kitSteps.set(kit, [
      {
        key: 'setup',
        origin: '',
        service: 'hephaestus',
        type: 'task',
        request: {
          title: 'Set up Quarterly review',
          description: 'Install it, build it.',
          agentId: '$ref:steps.setupAgent.id',
        },
        dependsOn: ['project', 'setupAgent'],
        projectId: '$ref:steps.project.id',
      },
    ]);
    const body = {
      name: 'Review',
      slug: 'review',
      starterKit: {
        versionId: kit,
        parameters: { title: 'Quarterly review' },
        setupAgent: { modelProvider: 'ollama', model: 'llama3' },
      },
    };
    // The task can't be made yet: the step stops after the account.
    owners.down('createTask');
    await owner.post(`/v1/onboardings/${id}/project`).send(body).expect(503);
    expect(owners.accounts).toHaveLength(1);

    owners.failuresCleared();
    const done = await owner
      .post(`/v1/onboardings/${id}/project`)
      .send(body)
      .expect(200);
    // The same account, taken over; a member, and the project's editor.
    expect(owners.accounts).toEqual([
      expect.objectContaining({
        name: 'Setup: Review',
        createdBy: OLGA,
        member: true,
      }),
    ]);
    const [account] = owners.accounts;
    const project = polis.groups.find((g) => g.slug === 'review')!;
    expect(owners.roles).toEqual([
      expect.objectContaining({
        projectId: project.id,
        serviceAccountId: account.id,
        role: 'editor',
      }),
    ]);
    const [made] = [...owners.madePlans.values()];
    expect(made.body).toMatchObject({
      setupAgent: {
        source: { ref: 'template:setup-agent@^1' },
        parameters: { modelProvider: 'ollama', model: 'llama3' },
      },
    });
    expect(owners.agents.map((agent) => agent.name)).toEqual(['Setup agent']);
    const [task] = [...owners.tasks.values()];
    expect(task).toMatchObject({
      projectId: project.id,
      body: { agentId: owners.agents[0].id, title: 'Set up Quarterly review' },
    });
    expect(done.body.steps.project.starterKit).toEqual({
      versionId: kit,
      planId: made.plan.id,
      planApplicationId: expect.any(String),
      serviceAccountId: account.id,
      setupTaskId: task.id,
      repositoryId: null,
    });
    // No kit automation: the onboarding's own one is made.
    expect(kairos.automations).toHaveLength(1);
  });

  it('gives the kit’s project a new repository in the GitHub organization chosen', async () => {
    const olga = await asPerson(app, OLGA);
    const { id } = (await olga.post('/v1/onboardings').expect(201)).body as {
      id: string;
    };
    const orgId = (
      await olga
        .post(`/v1/onboardings/${id}/organization`)
        .send({ name: 'Acme', slug: 'acme' })
        .expect(200)
    ).body.organizationId as string;
    const owner = await asPerson(app, OLGA, orgId);
    const installationId = uuidv7();
    proxenos.add(orgId, {
      id: installationId,
      status: 'active',
      account: { login: 'acme-gh', type: 'Organization' },
    });

    const kit = uuidv7();
    owners.kitSteps.set(kit, []);
    const body = {
      name: 'Site',
      slug: 'site',
      starterKit: {
        versionId: kit,
        newRepository: { name: 'site', private: true },
      },
    };
    // The installation comes first.
    await owner.post(`/v1/onboardings/${id}/project`).send(body).expect(400);
    const chosen = await owner
      .post(`/v1/onboardings/${id}/github`)
      .send({ installationId })
      .expect(200);
    expect(chosen.body.steps.github).toEqual({
      status: 'done',
      installationId,
      account: 'acme-gh',
      accountType: 'Organization',
    });
    expect(chosen.body.nextStep).toBe('structure');

    const done = await owner
      .post(`/v1/onboardings/${id}/project`)
      .send(body)
      .expect(200);
    const [made] = [...owners.repositories.values()];
    expect(made).toMatchObject({ installationId, name: 'site', private: true });
    const [link] = owners.links;
    expect(link).toMatchObject({
      repositoryId: made.id,
      projectId: done.body.steps.project.projectId,
    });
    expect(done.body.steps.project.starterKit.repositoryId).toBe(made.id);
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
