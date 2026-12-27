import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import type { ProvisioningPlan } from '@initium/applications';

import { asPerson, createApp } from './app.js';
import type { FakePlanGateway } from './fake-plan-gateway.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const ORG = uuidv7();
const SERVICE_ACCOUNT = uuidv7();
const REPOSITORY = uuidv7();

/** A plan as Archeion makes one: a project, an agent and the setup task. */
function plan(overrides: Partial<ProvisioningPlan> = {}): ProvisioningPlan {
  return {
    id: uuidv7(),
    organizationId: ORG,
    source: {
      kind: 'starter-kit',
      itemId: uuidv7(),
      versionId: uuidv7(),
      name: 'site',
      version: '1.0.0',
      status: 'published',
    },
    parameters: { name: 'site' },
    projectId: null,
    steps: [
      {
        key: 'project',
        service: 'polis',
        type: 'project',
        request: { name: 'Site', slug: 'site', description: 'A site' },
        dependsOn: [],
        projectId: null,
      },
      {
        key: 'builder',
        service: 'agora',
        type: 'agent',
        request: {
          name: 'site-builder',
          description: 'Builds it',
          version: { instructions: 'Build.' },
        },
        dependsOn: [],
        projectId: null,
      },
      {
        key: 'setup',
        service: 'hephaestus',
        type: 'task',
        request: {
          title: 'Set up site',
          description: 'Install it.',
          agentId: '$ref:steps.builder.id',
          scaffold: { templateVersionId: uuidv7(), parameters: {} },
        },
        dependsOn: ['builder', 'project'],
        projectId: '$ref:steps.project.id',
      },
    ],
    files: [],
    inputsSha256: 'a'.repeat(64),
    outputSha256: 'b'.repeat(64),
    createdBy: 'someone',
    createdAt: new Date().toISOString(),
    ...overrides,
  } as ProvisioningPlan;
}

describe('Plan applications (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let owners: FakePlanGateway;
  const OLGA = uuidv7();

  beforeEach(async () => {
    ({ app, polis, owners } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('applies a plan step by step with the person’s token, once', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const p = plan();
    owners.add(p);
    owners.agentCopyLag = 1;
    const applied = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({
        planId: p.id,
        serviceAccountId: SERVICE_ACCOUNT,
        repositoryId: REPOSITORY,
      })
      .expect(201);
    const project = polis.groups.find((g) => g.slug === 'site')!;
    const agent = owners.agents[0];
    const [task] = [...owners.tasks.values()];
    const link = owners.links[0];
    expect(applied.headers.location).toBe(
      `/v1/organizations/${ORG}/plan-applications/${applied.body.id}`,
    );
    expect(applied.body).toMatchObject({
      status: 'completed',
      planId: p.id,
      projectId: project.id,
      taskId: task.id,
      serviceAccountId: SERVICE_ACCOUNT,
      repositoryId: REPOSITORY,
      createdBy: OLGA,
    });
    expect(applied.body.steps.map((s: { key: string }) => s.key)).toEqual([
      'project',
      'access',
      'repository',
      'builder',
      'setup',
    ]);
    // The setup task's service account may work in the new project.
    expect(owners.roles).toEqual([
      expect.objectContaining({
        projectId: project.id,
        serviceAccountId: SERVICE_ACCOUNT,
        role: 'editor',
      }),
    ]);
    expect(owners.versions[0]).toMatchObject({
      agentId: agent.id,
      published: true,
      body: { instructions: 'Build.' },
    });
    expect(link).toMatchObject({
      projectId: project.id,
      repositoryId: REPOSITORY,
    });
    expect(task).toMatchObject({
      projectId: project.id,
      body: {
        agentId: agent.id,
        serviceAccountId: SERVICE_ACCOUNT,
        repository: { linkId: link.id },
      },
    });
    // Every call with the person's own token.
    expect(new Set([...owners.tokens, ...polis.tokens]).size).toBe(1);

    // Applying it again returns the application.
    const again = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id, serviceAccountId: SERVICE_ACCOUNT })
      .expect(200);
    expect(again.body.id).toBe(applied.body.id);
    expect(owners.agents).toHaveLength(1);

    await olga
      .get(`/v1/organizations/${ORG}/plan-applications/${applied.body.id}`)
      .expect(200);
    const list = await olga
      .get(`/v1/organizations/${ORG}/plan-applications?planId=${p.id}`)
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    // Another person's is a 404.
    const anna = await asPerson(app, uuidv7(), ORG);
    await anna
      .get(`/v1/organizations/${ORG}/plan-applications/${applied.body.id}`)
      .expect(404);

    const events = await outboxEvents(app);
    expect(
      events.find((e) => e.eventType === 'plan-application.completed'),
    ).toMatchObject({
      aggregateId: applied.body.id,
      payload: { planId: p.id, projectId: project.id, taskId: task.id },
    });
  });

  it('creates a new repository for the project and links it', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const p = plan();
    owners.add(p);
    const installationId = uuidv7();
    const base = `/v1/organizations/${ORG}/plan-applications`;
    // Not both an existing and a new repository.
    await olga
      .post(base)
      .send({
        planId: p.id,
        serviceAccountId: SERVICE_ACCOUNT,
        repositoryId: REPOSITORY,
        newRepository: { installationId, name: 'site' },
      })
      .expect(400);

    // Proxenos doesn't answer the first time: resumed, made once.
    owners.down('createRepository');
    const stopped = await olga
      .post(base)
      .send({
        planId: p.id,
        serviceAccountId: SERVICE_ACCOUNT,
        newRepository: { installationId, name: 'site', private: false },
      })
      .expect(201);
    expect(stopped.body).toMatchObject({
      status: 'stopped',
      repositoryId: null,
    });
    expect(
      stopped.body.steps.find(
        (s: { key: string }) => s.key === 'newRepository',
      ),
    ).toMatchObject({ status: 'failed', error: { status: 503 } });
    const done = await olga
      .post(`${base}/${stopped.body.id}/resume`)
      .expect(200);
    const [[key, made]] = [...owners.repositories];
    expect(key).toBe(`plan-application:${stopped.body.id}:newRepository`);
    expect(made).toMatchObject({
      installationId,
      name: 'site',
      private: false,
    });
    expect(done.body).toMatchObject({
      status: 'completed',
      repositoryId: made.id,
    });
    expect(done.body.steps.map((s: { key: string }) => s.key)).toEqual([
      'project',
      'access',
      'newRepository',
      'repository',
      'builder',
      'setup',
    ]);
    const [link] = owners.links;
    expect(link.repositoryId).toBe(made.id);
    expect([...owners.tasks.values()][0].body).toMatchObject({
      repository: { linkId: link.id },
    });
  });

  it('makes a plan’s automation in its project, for its agent, once', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const base = plan();
    const p = plan({
      steps: [
        base.steps[0],
        base.steps[1],
        {
          key: 'work',
          service: 'kairos',
          type: 'automation',
          request: {
            name: 'Work for the builder',
            trigger: {
              type: 'ergon.work-assigned',
              agentId: '$ref:steps.builder.id',
            },
            action: {},
          },
          dependsOn: ['project', 'builder'],
          projectId: '$ref:steps.project.id',
        },
      ],
    } as Partial<ProvisioningPlan>);
    owners.add(p);
    // Kairos doesn't answer the first time: the step stops, and resumes.
    owners.down('createAutomation');
    const stopped = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id })
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
    expect(stopped.body.steps[2]).toMatchObject({
      key: 'work',
      service: 'kairos',
      status: 'failed',
    });
    const resumed = await olga
      .post(
        `/v1/organizations/${ORG}/plan-applications/${stopped.body.id}/resume`,
      )
      .expect(200);
    expect(resumed.body.status).toBe('completed');
    const project = polis.groups.find((g) => g.slug === 'site')!;
    expect(owners.automations).toEqual([
      {
        id: resumed.body.steps[2].resourceId,
        projectId: project.id,
        createdBy: OLGA,
        body: {
          name: 'Work for the builder',
          trigger: {
            type: 'ergon.work-assigned',
            agentId: owners.agents[0].id,
          },
          action: {},
        },
      },
    ]);
  });

  it('makes a plan’s task and work templates in its project, with its setup task', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const base = plan();
    const p = plan({
      steps: [
        ...base.steps,
        {
          key: 'features',
          service: 'hephaestus',
          type: 'task-template',
          request: {
            name: 'New feature in Site',
            title: 'Add {{feature}}',
            instructions: 'Implement {{feature}}.',
            inputs: [{ name: 'feature' }],
          },
          dependsOn: ['project'],
          projectId: '$ref:steps.project.id',
        },
        {
          key: 'release',
          service: 'ergon',
          type: 'work-template',
          request: {
            name: 'Release',
            content: { type: 'task', title: 'Release Site' },
          },
          dependsOn: ['project'],
          projectId: '$ref:steps.project.id',
        },
      ],
    } as Partial<ProvisioningPlan>);
    owners.add(p);
    // Ergon doesn't answer the first time: the step stops, and resumes
    // without a second task template.
    owners.down('createWorkTemplate');
    const stopped = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id, serviceAccountId: uuidv7() })
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
    const release = stopped.body.steps.find(
      (step: { key: string }) => step.key === 'release',
    );
    expect(release).toMatchObject({ service: 'ergon', status: 'failed' });
    const resumed = await olga
      .post(
        `/v1/organizations/${ORG}/plan-applications/${stopped.body.id}/resume`,
      )
      .expect(200);
    expect(resumed.body.status).toBe('completed');
    // The setup task is still the one with the service account.
    expect(resumed.body.taskId).toBe([...owners.tasks.values()][0].id);
    const project = polis.groups.find((g) => g.slug === 'site')!;
    expect(
      owners.templates.map((t) => [
        t.kind,
        t.projectId,
        t.createdBy,
        t.body.name,
      ]),
    ).toEqual([
      ['task', project.id, OLGA, 'New feature in Site'],
      ['work', project.id, OLGA, 'Release'],
    ]);
  });

  it('makes a plan’s policy set, council, workflow and knowledge, versions published and pinned', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const [project, builder] = plan().steps;
    const inProject = '$ref:steps.project.id';
    const p = plan({
      steps: [
        project,
        {
          key: 'guard',
          service: 'themis',
          type: 'policy-set',
          request: {
            name: 'Guardrails',
            scope: 'agent',
            version: {
              modules: [{ path: 'p.rego', content: 'package policy' }],
            },
          },
          dependsOn: [],
          projectId: null,
        },
        {
          ...builder,
          request: {
            name: 'site-builder',
            description: 'Builds it',
            version: {
              instructions: 'Build.',
              policySetVersionId: '$ref:steps.guard.versionId',
            },
          },
          dependsOn: ['guard'],
        },
        {
          key: 'council',
          service: 'agora',
          type: 'council',
          request: {
            key: 'site-council',
            name: 'Site council',
            description: '',
            version: {
              facilitator: { agentId: '$ref:steps.builder.id' },
              members: [],
            },
          },
          dependsOn: ['builder'],
          projectId: null,
        },
        {
          key: 'workflow',
          service: 'kairos',
          type: 'workflow',
          request: {
            name: 'Review',
            version: { definition: { start: 'end', steps: {} } },
          },
          dependsOn: ['project'],
          projectId: inProject,
        },
        {
          key: 'checklist',
          service: 'episteme',
          type: 'resource',
          request: {
            knowledgeType: 'procedure',
            title: 'Checklist',
            content: '# Checklist',
          },
          dependsOn: ['project'],
          projectId: inProject,
        },
      ],
    } as Partial<ProvisioningPlan>);
    owners.add(p);

    // Themis doesn't answer the policy set's publishing: the step stops
    // with the set and its version recorded.
    owners.down('publishVersionOf');
    const resume = (id: string) =>
      olga
        .post(`/v1/organizations/${ORG}/plan-applications/${id}/resume`)
        .expect(200);
    const stopped = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id })
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
    expect(stopped.body.steps[1]).toMatchObject({
      key: 'guard',
      status: 'failed',
    });

    // Resumed, it publishes that version (no second set or version), then
    // stops at the knowledge: Olga isn't a person of the organization yet.
    const again = await resume(stopped.body.id);
    expect(again.body.status).toBe('stopped');
    expect(
      again.body.steps.find((s: { key: string }) => s.key === 'checklist'),
    ).toMatchObject({
      status: 'failed',
      error: { code: 'APPLICATION_INVALID' },
    });
    const person = uuidv7();
    owners.persons.set(OLGA, person);
    const resumed = await resume(stopped.body.id);
    const site = polis.groups.find((g) => g.slug === 'site')!;
    const guard = owners.versioned.find((v) => v.kind === 'policy-set')!;
    expect(resumed.body.status).toBe('completed');

    expect(
      owners.versioned.map((v) => [
        v.kind,
        v.projectId,
        v.createdBy,
        v.versions.map((version) => version.published),
      ]),
    ).toEqual([
      ['policy-set', null, OLGA, [true]],
      ['council', null, OLGA, [true]],
      ['workflow', site.id, OLGA, [true]],
    ]);
    // The policy set's request without its version; the agent pins it.
    expect(guard.body).toEqual({ name: 'Guardrails', scope: 'agent' });
    expect(owners.versions[0].body.policySetVersionId).toBe(
      guard.versions[0].id,
    );
    const council = owners.versioned.find((v) => v.kind === 'council')!;
    expect(council.versions[0].body.facilitator).toEqual({
      agentId: owners.agents[0].id,
    });
    expect(owners.knowledge).toEqual([
      {
        id: expect.any(String),
        projectId: site.id,
        createdBy: OLGA,
        body: {
          knowledgeType: 'procedure',
          title: 'Checklist',
          content: '# Checklist',
          stewards: [{ role: 'owner', personId: person }],
        },
      },
    ]);
  });

  it('stops at a refused step and resumes from it', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const p = plan();
    owners.add(p);
    owners.refuse('publishAgentVersion', 'AGENT_VERSION_INVALID');
    const stopped = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id, serviceAccountId: SERVICE_ACCOUNT })
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
    expect(stopped.body.steps[2]).toMatchObject({
      key: 'builder',
      status: 'failed',
      error: { status: 409, code: 'AGENT_VERSION_INVALID' },
    });
    expect(
      stopped.body.steps.slice(0, 2).map((s: { status: string }) => s.status),
    ).toEqual(['done', 'done']);
    expect(stopped.body.taskId).toBeNull();

    const resumed = await olga
      .post(
        `/v1/organizations/${ORG}/plan-applications/${stopped.body.id}/resume`,
      )
      .expect(200);
    expect(resumed.body.status).toBe('completed');
    // What was done stays done: one project, one agent, one version.
    expect(polis.groups.filter((g) => g.slug === 'site')).toHaveLength(1);
    expect(owners.agents).toHaveLength(1);
    expect(owners.versions).toHaveLength(1);
    // Resuming a completed one changes nothing.
    await olga
      .post(
        `/v1/organizations/${ORG}/plan-applications/${stopped.body.id}/resume`,
      )
      .expect(200);

    const events = await outboxEvents(app);
    expect(
      events.find((e) => e.eventType === 'plan-application.stopped'),
    ).toMatchObject({
      payload: { stoppedAt: 'builder', code: 'AGENT_VERSION_INVALID' },
    });
  });

  it('takes over a project the person made when the answer was lost', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const p = plan();
    owners.add(p);
    polis.fail('createProject', 'lost');
    const applied = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id, serviceAccountId: SERVICE_ACCOUNT })
      .expect(201);
    expect(applied.body.status).toBe('stopped');
    const resumed = await olga
      .post(
        `/v1/organizations/${ORG}/plan-applications/${applied.body.id}/resume`,
      )
      .expect(200);
    expect(resumed.body.status).toBe('completed');
    expect(polis.groups.filter((g) => g.slug === 'site')).toHaveLength(1);
  });

  it('applies to an existing project, and refuses what it can’t apply', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const existing = uuidv7();
    const p = plan({ projectId: existing });
    p.steps = p.steps
      .filter((s) => s.key !== 'project')
      .map((s) => (s.key === 'setup' ? { ...s, projectId: existing } : s));
    owners.add(p);

    // The setup task needs a service account.
    const invalid = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id })
      .expect(409);
    expect(invalid.body.code).toBe('APPLICATION_INVALID');

    const applied = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({
        planId: p.id,
        serviceAccountId: SERVICE_ACCOUNT,
        repositoryId: REPOSITORY,
      })
      .expect(201);
    expect(applied.body.projectId).toBe(existing);
    expect(
      applied.body.steps.slice(0, 2).map((s: { key: string }) => s.key),
    ).toEqual(['access', 'repository']);
    expect(owners.roles[0].projectId).toBe(existing);
    expect(owners.links[0].projectId).toBe(existing);

    // A plan without a project has nothing to link a repository to.
    const agentsOnly = plan({ steps: [plan().steps[1]] });
    owners.add(agentsOnly);
    const noProject = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: agentsOnly.id, repositoryId: REPOSITORY })
      .expect(409);
    expect(noProject.body.code).toBe('APPLICATION_INVALID');
    await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: agentsOnly.id })
      .expect(201);

    // Another organization's plan, a token for another organization, a service.
    await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: uuidv7() })
      .expect(404);
    const elsewhere = await asPerson(app, OLGA, uuidv7());
    // Krepis: another organization's route is a 404 for this token.
    await elsewhere
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id })
      .expect(404);
    await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: 'nope' })
      .expect(400);
  });

  it('stops with 503 on the step whose owner doesn’t answer', async () => {
    const olga = await asPerson(app, OLGA, ORG);
    const p = plan();
    owners.add(p);
    owners.down('createTask');
    const stopped = await olga
      .post(`/v1/organizations/${ORG}/plan-applications`)
      .send({ planId: p.id, serviceAccountId: SERVICE_ACCOUNT })
      .expect(201);
    expect(stopped.body.status).toBe('stopped');
    expect(stopped.body.steps[3]).toMatchObject({
      key: 'setup',
      status: 'failed',
      error: { status: 503 },
    });
  });
});
