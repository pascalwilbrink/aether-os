import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import type { Principal } from '@initium/core';

import { FakePolis, subOf } from '../../../test/fake-polis.js';
import { FakeKairos } from '../../../test/fake-kairos.js';
import { FakeProxenos } from '../../../test/fake-proxenos.js';
import { FakePylon } from '../../../test/fake-pylon.js';
import { newSteps } from './domain/index.js';
import type { OnboardingEntity } from './onboarding.entity.js';
import { OnboardingMapper } from './onboarding.mapper.js';
import type { KitProjects } from './kit-projects.js';
import { OnboardingService, type Caller } from './onboarding.service.js';
import type {
  Mutation,
  OnboardingStore,
  PendingEvent,
} from './onboarding.store.js';

/** `OnboardingStore` in memory, with the events it would publish. */
class MemoryStore {
  readonly rows = new Map<string, OnboardingEntity>();
  readonly events: PendingEvent['eventType'][] = [];
  readonly payloads: PendingEvent[] = [];

  get(id: string, sub: string) {
    const row = this.rows.get(id);
    if (row?.userSub !== sub) throw new NotFoundException();
    return Promise.resolve(structuredClone(row));
  }

  start(sub: string) {
    const existing = [...this.rows.values()].find(
      (r) => r.userSub === sub && r.status === 'in_progress',
    );
    if (existing) {
      return Promise.resolve({
        onboarding: structuredClone(existing),
        created: false,
      });
    }
    const now = new Date();
    const row: OnboardingEntity = {
      id: randomUUID(),
      userSub: sub,
      status: 'in_progress',
      organizationId: null,
      steps: newSteps(),
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      version: 1,
    };
    this.rows.set(row.id, row);
    this.events.push('onboarding.started');
    return Promise.resolve({ onboarding: structuredClone(row), created: true });
  }

  async change(id: string, sub: string, mutate: Mutation) {
    const row = await this.get(id, sub);
    const events = mutate(row);
    if (events === false) return row;
    row.version += 1;
    this.rows.set(id, structuredClone(row));
    for (const event of events) {
      this.events.push(event.eventType);
      this.payloads.push(event);
    }
    return row;
  }
}

const person = (sub: string, organizationId: string | null = null): Caller => ({
  principal: {
    sub,
    subType: 'user',
    organizationId,
    organizationRoles: organizationId ? ['owner'] : [],
    projectRoles: {},
    projectId: null,
    taskId: null,
    taskTreeId: null,
    agentId: null,
    agentVersionId: null,
    sessionId: null,
    actor: null,
    scopes: [],
  } satisfies Principal,
  token: organizationId ? `${sub}@${organizationId}` : sub,
});

const problem = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    const e = error as {
      code?: string;
      status?: number;
      getStatus?: () => number;
    };
    return { code: e.code, status: e.status ?? e.getStatus?.() };
  }
  throw new Error('Expected a problem');
};

describe('OnboardingService', () => {
  let polis: FakePolis;
  let pylon: FakePylon;
  let kairos: FakeKairos;
  let proxenos: FakeProxenos;
  let kits: KitProjects['make'];
  let store: MemoryStore;
  let service: OnboardingService;
  const olga = person('olga');

  beforeEach(() => {
    polis = new FakePolis();
    pylon = new FakePylon();
    kairos = new FakeKairos();
    proxenos = new FakeProxenos();
    kits = () => Promise.reject(new Error('No kits in these tests'));
    store = new MemoryStore();
    service = new OnboardingService(
      store as unknown as OnboardingStore,
      new OnboardingMapper(),
      polis,
      pylon,
      kairos,
      { make: (...args) => kits(...args) } as KitProjects,
      proxenos,
    );
  });

  /** An onboarding with its organization, and Olga's token for it. */
  const withOrganization = async () => {
    const { onboarding } = await service.start(olga.principal);
    const done = await service.organization(onboarding.id, olga, {
      name: 'Acme',
      slug: 'acme',
    });
    return { id: onboarding.id, org: person('olga', done.organizationId) };
  };

  it('starts one onboarding per person, theirs alone', async () => {
    const first = await service.start(olga.principal);
    expect(first.created).toBe(true);
    expect(first.onboarding).toMatchObject({
      userId: 'olga',
      status: 'in_progress',
      nextStep: 'organization',
    });
    const again = await service.start(olga.principal);
    expect(again).toMatchObject({
      created: false,
      onboarding: { id: first.onboarding.id },
    });
    expect(
      (await problem(service.get(first.onboarding.id, person('mia').principal)))
        .status,
    ).toBe(404);

    const agent = { ...olga.principal, subType: 'service_account' as const };
    expect((await problem(service.start(agent))).status).toBe(403);
  });

  it('creates the organization with the person’s token, once', async () => {
    const { onboarding } = await service.start(olga.principal);
    const done = await service.organization(onboarding.id, olga, {
      name: 'Acme',
      slug: 'acme',
    });
    expect(done).toMatchObject({
      organizationId: polis.organizations[0].id,
      nextStep: 'structure',
      steps: { organization: { status: 'done', slug: 'acme' } },
    });
    expect(polis.tokens).toEqual(['olga']);
    // The same request again changes nothing; another is refused.
    await service.organization(onboarding.id, olga, {
      name: 'Acme',
      slug: 'acme',
    });
    expect(polis.organizations).toHaveLength(1);
    expect(
      (
        await problem(
          service.organization(onboarding.id, olga, {
            name: 'Other',
            slug: 'other',
          }),
        )
      ).code,
    ).toBe('STEP_DONE');
    expect(store.events).toEqual([
      'onboarding.started',
      'onboarding.step-finished',
    ]);
  });

  it('takes over an organization whose answer was lost, never someone else’s', async () => {
    const { onboarding } = await service.start(olga.principal);
    polis.fail('createOrganization', 'lost');
    expect(
      (
        await problem(
          service.organization(onboarding.id, olga, {
            name: 'Acme',
            slug: 'acme',
          }),
        )
      ).status,
    ).toBe(503);
    const retried = await service.organization(onboarding.id, olga, {
      name: 'Acme',
      slug: 'acme',
    });
    expect(retried.organizationId).toBe(polis.organizations[0].id);
    expect(polis.organizations).toHaveLength(1);

    const mia = person('mia');
    const theirs = await service.start(mia.principal);
    const taken = await problem(
      service.organization(theirs.onboarding.id, mia, {
        name: 'Acme',
        slug: 'acme',
      }),
    );
    expect(taken).toEqual({ code: 'ORGANIZATION_SLUG_TAKEN', status: 409 });
    // Nothing recorded: another slug works.
    const other = await service.organization(theirs.onboarding.id, mia, {
      name: 'Acme',
      slug: 'acme-2',
    });
    expect(other.steps.organization.status).toBe('done');
  });

  it('needs the organization first, then a token for it', async () => {
    const { onboarding } = await service.start(olga.principal);
    expect(
      (
        await problem(
          service.project(onboarding.id, olga, { name: 'Web', slug: 'web' }),
        )
      ).code,
    ).toBe('ORGANIZATION_REQUIRED');
    const { id } = await withOrganizationFor(onboarding.id);
    expect(
      await problem(service.project(id, olga, { name: 'Web', slug: 'web' })),
    ).toEqual({
      code: 'ORGANIZATION_TOKEN_REQUIRED',
      status: 403,
    });
    expect(
      (
        await problem(
          service.project(id, person('olga', randomUUID()), {
            name: 'Web',
            slug: 'web',
          }),
        )
      ).code,
    ).toBe('ORGANIZATION_TOKEN_REQUIRED');
  });

  const withOrganizationFor = async (id: string) => {
    const done = await service.organization(id, olga, {
      name: 'Acme',
      slug: 'acme',
    });
    return { id, org: person('olga', done.organizationId) };
  };

  it('creates departments and teams, resuming where a failure stopped', async () => {
    const { id, org } = await withOrganization();
    const body = {
      departments: [
        { key: 'eng', name: 'Engineering' },
        { key: 'ops', name: 'Operations' },
      ],
      teams: [{ key: 'web', name: 'Web', departmentKeys: ['eng', 'ops'] }],
    };
    polis.fail('createTeam');
    const half = await problem(service.structure(id, org, body));
    expect(half.status).toBe(503);
    const stopped = await service.get(id, olga.principal);
    expect(stopped.steps.structure.status).toBe('in_progress');
    expect(
      stopped.steps.structure.departments.every((d) => d.departmentId),
    ).toBe(true);
    expect(stopped.nextStep).toBe('structure');

    // A different plan for what exists is refused; the same one finishes it.
    expect(
      (
        await problem(
          service.structure(id, org, {
            departments: [{ key: 'eng', name: 'Eng' }],
            teams: [],
          }),
        )
      ).code,
    ).toBe('STEP_PLAN_CHANGED');
    const done = await service.structure(id, org, body);
    expect(done.steps.structure.status).toBe('done');
    expect(polis.groups.filter((g) => g.kind === 'department')).toHaveLength(2);
    const team = polis.groups.find((g) => g.kind === 'team')!;
    expect(team.departmentIds).toEqual(
      done.steps.structure.departments.map((d) => d.departmentId),
    );
    expect(polis.tokens.slice(1).every((t) => t === org.token)).toBe(true);

    const finished = store.payloads.find(
      (e) =>
        e.eventType === 'onboarding.step-finished' &&
        e.payload.step === 'structure',
    );
    expect(finished!.payload).toMatchObject({ outcome: 'done' });
    expect(
      (finished!.payload as { createdIds: string[] }).createdIds,
    ).toHaveLength(3);
  });

  it('takes over a department its own earlier attempt created, and lets a refused slug be corrected', async () => {
    const { id, org } = await withOrganization();
    polis.fail('createDepartment', 'lost');
    await problem(
      service.structure(id, org, {
        departments: [{ key: 'eng', name: 'Engineering' }],
        teams: [],
      }),
    );
    const done = await service.structure(id, org, {
      departments: [{ key: 'eng', name: 'Engineering' }],
      teams: [],
    });
    expect(done.steps.structure.departments[0].departmentId).toBe(
      polis.groups[0].id,
    );
    expect(polis.groups).toHaveLength(1);

    // Someone else's slug: refused, and the plan can change what wasn't created.
    const other = await withOrganizationOf('mia', 'beta');
    polis.groups.push({
      ...polis.groups[0],
      id: randomUUID(),
      organizationId: other.org.principal.organizationId!,
      slug: 'sales',
      createdBy: 'someone-else',
    });
    const body = {
      departments: [
        { key: 'eng', name: 'Engineering' },
        { key: 'sales', name: 'Sales' },
      ],
      teams: [],
    };
    expect(
      (await problem(service.structure(other.id, other.org, body))).code,
    ).toBe('DEPARTMENT_SLUG_TAKEN');
    const corrected = await service.structure(other.id, other.org, {
      departments: [
        body.departments[0],
        { key: 'sales', name: 'Sales', slug: 'sales-team' },
      ],
      teams: [],
    });
    expect(corrected.steps.structure).toMatchObject({ status: 'done' });
  });

  const withOrganizationOf = async (sub: string, slug: string) => {
    const caller = person(sub);
    const { onboarding } = await service.start(caller.principal);
    const done = await service.organization(onboarding.id, caller, {
      name: slug,
      slug,
    });
    return { id: onboarding.id, org: person(sub, done.organizationId) };
  };

  it('creates the first project, in a department of the structure', async () => {
    const { id, org } = await withOrganization();
    const early = await problem(
      service.project(id, org, {
        name: 'Web',
        slug: 'web',
        departmentKey: 'eng',
      }),
    );
    expect(early.status).toBe(400);
    await service.structure(id, org, {
      departments: [{ key: 'eng', name: 'Engineering' }],
      teams: [],
    });
    const done = await service.project(id, org, {
      name: 'Website',
      slug: 'website',
      departmentKey: 'eng',
    });
    expect(done.steps.project).toMatchObject({
      status: 'done',
      slug: 'website',
      departmentKey: 'eng',
    });
    const project = polis.groups.find((g) => g.kind === 'project')!;
    expect(project.departmentId).toBe(
      done.steps.structure.departments[0].departmentId,
    );
  });

  it('gives the first project an automation that starts agents on its work, once', async () => {
    const { id, org } = await withOrganization();
    const website = { name: 'Website', slug: 'website' };
    const done = await service.project(id, org, website);
    await service.project(id, org, website);
    expect(kairos.automations).toEqual([
      {
        token: org.token,
        organizationId: org.principal.organizationId,
        projectId: done.steps.project.projectId,
      },
    ]);
  });

  it('keeps the project when Kairos can’t make its automation', async () => {
    const { id, org } = await withOrganization();
    kairos.down = true;
    const done = await service.project(id, org, {
      name: 'Website',
      slug: 'website',
    });
    expect(done.steps.project.status).toBe('done');
    expect(kairos.automations).toEqual([]);
  });

  it('records the GitHub installation, then gives the kit’s project a new repository in it', async () => {
    const { id, org } = await withOrganization();
    const organizationId = org.principal.organizationId!;
    const installationId = randomUUID();
    const personal = randomUUID();
    proxenos.add(organizationId, {
      id: installationId,
      status: 'active',
      account: { login: 'acme', type: 'Organization' },
    });
    proxenos.add(organizationId, {
      id: personal,
      status: 'suspended',
      account: { login: 'olga', type: 'User' },
    });
    const kit = {
      versionId: randomUUID(),
      parameters: {},
      newRepository: { name: 'website' },
    };
    const project = { name: 'Website', slug: 'website', starterKit: kit };
    // The installation comes first.
    expect((await problem(service.project(id, org, project))).status).toBe(400);
    expect(
      (await problem(service.github(id, org, { installationId: personal })))
        .code,
    ).toBe('INSTALLATION_NOT_ACTIVE');
    expect(
      (await problem(service.github(id, org, { installationId: randomUUID() })))
        .status,
    ).toBe(404);
    const chosen = await service.github(id, org, { installationId });
    expect(chosen.steps.github).toEqual({
      status: 'done',
      installationId,
      account: 'acme',
      accountType: 'Organization',
    });
    expect(proxenos.tokens.every((token) => token === org.token)).toBe(true);
    expect(
      (
        await problem(
          service.project(id, org, {
            ...project,
            starterKit: { ...kit, repositoryId: randomUUID() },
          }),
        )
      ).status,
    ).toBe(400);

    const asked: Parameters<KitProjects['make']>[2][] = [];
    const repositoryId = randomUUID();
    kits = (_org, _caller, request) => {
      asked.push(request);
      return Promise.resolve({
        projectId: randomUUID(),
        planId: randomUUID(),
        planApplicationId: randomUUID(),
        serviceAccountId: null,
        setupTaskId: null,
        repositoryId,
        makesAutomation: false,
      });
    };
    const done = await service.project(id, org, project);
    expect(asked[0]).toMatchObject({
      repositoryId: null,
      newRepository: { name: 'website', installationId },
    });
    expect(done.steps.project.starterKit?.repositoryId).toBe(repositoryId);
  });

  it('passes the model key on to Pylon and keeps only the provider', async () => {
    const { id, org } = await withOrganization();
    expect(
      (await problem(service.modelKey(id, org, { provider: 'anthropic' })))
        .status,
    ).toBe(400);
    expect(
      (
        await problem(
          service.modelKey(id, org, {
            provider: 'ollama',
            apiKey: 'sk-12345678',
          }),
        )
      ).status,
    ).toBe(400);
    const done = await service.modelKey(id, org, {
      provider: 'anthropic',
      apiKey: 'sk-ant-secret-1',
    });
    expect(done.steps.modelKey).toEqual({
      status: 'done',
      provider: 'anthropic',
    });
    expect(JSON.stringify(done)).not.toContain('sk-ant');
    expect(JSON.stringify(store.rows.get(id))).not.toContain('sk-ant');
    expect(JSON.stringify(store.payloads)).not.toContain('sk-ant');
    expect(pylon.keys.get(`${org.principal.organizationId}/anthropic`)).toEqual(
      {
        apiKey: 'sk-ant-secret-1',
        baseUrl: undefined,
      },
    );
    expect(pylon.tokens).toEqual([org.token]);
    // Replacing it is allowed, and finishes the step only once.
    await service.modelKey(id, org, {
      provider: 'openai',
      apiKey: 'sk-openai-2',
    });
    expect(
      store.payloads.filter(
        (e) =>
          e.eventType === 'onboarding.step-finished' &&
          e.payload.step === 'modelKey',
      ),
    ).toHaveLength(1);
  });

  it('invites colleagues, giving access at once to those who have signed up', async () => {
    const { id, org } = await withOrganization();
    polis.signedUp.set('ada@example.com', 'ada-sub');
    // Ben's invitation is made, but the answer is lost.
    polis.fail('invitePerson', 'lost');
    const body = {
      invitations: [
        { name: 'Ben', email: 'ben@example.com', role: 'member' as const },
        { name: 'Ada', email: 'Ada@Example.com', role: 'admin' as const },
      ],
    };
    expect((await problem(service.invitations(id, org, body))).status).toBe(
      503,
    );
    const done = await service.invitations(id, org, body);
    const ben = polis.invitations.find((i) => i.role === 'member')!;
    const ada = polis.invitations.find((i) => i.role === 'admin')!;
    expect(done.steps.invitations.invitations).toMatchObject([
      {
        email: 'ben@example.com',
        outcome: 'invited',
        invitationId: ben.id,
        membershipId: null,
      },
      {
        email: 'ada@example.com',
        outcome: 'member',
        role: 'admin',
        invitationId: ada.id,
        membershipId: ada.membershipId,
      },
    ]);
    expect(polis.invitations).toHaveLength(2);
    expect(polis.persons).toHaveLength(2);
    expect(
      polis.memberships.find((m) => m.subject === 'ada-sub')?.roles,
    ).toEqual(['admin']);

    // Someone who is a member already (the owner) is just a member.
    const again = await withOrganizationOf('zed', 'zed-co');
    polis.signedUp.set('zed@example.com', 'zed');
    const self = await service.invitations(again.id, again.org, {
      invitations: [{ name: 'Zed', email: 'zed@example.com', role: 'member' }],
    });
    expect(self.steps.invitations.invitations[0]).toMatchObject({
      outcome: 'member',
      invitationId: null,
      membershipId: null,
    });
  });

  it('skips, completes and abandons', async () => {
    const { id, org } = await withOrganization();
    await service.skip(id, olga.principal, 'structure');
    expect(
      (
        await problem(
          service.structure(id, org, { departments: [], teams: [] }),
        )
      ).code,
    ).toBe('STEP_DONE');
    await service.modelKey(id, org, {
      provider: 'mistral',
      apiKey: 'mistral-key-1',
    });
    const completed = await service.complete(id, olga.principal);
    expect(completed).toMatchObject({
      status: 'completed',
      nextStep: null,
      steps: {
        structure: { status: 'skipped' },
        project: { status: 'skipped' },
        modelKey: { status: 'done' },
        github: { status: 'skipped' },
        invitations: { status: 'skipped' },
      },
    });
    await service.complete(id, olga.principal);
    expect(
      store.events.filter((e) => e === 'onboarding.completed'),
    ).toHaveLength(1);
    expect(
      (await problem(service.skip(id, olga.principal, 'project'))).code,
    ).toBe('ONBOARDING_CLOSED');
    expect((await problem(service.abandon(id, olga.principal))).code).toBe(
      'INVALID_TRANSITION',
    );

    const next = await service.start(olga.principal);
    expect(next.created).toBe(true);
    const abandoned = await service.abandon(next.onboarding.id, olga.principal);
    expect(abandoned.status).toBe('abandoned');
    await service.abandon(next.onboarding.id, olga.principal);
    expect(
      store.events.filter((e) => e === 'onboarding.abandoned'),
    ).toHaveLength(1);
    expect(
      (await problem(service.complete(next.onboarding.id, olga.principal)))
        .code,
    ).toBe('ONBOARDING_CLOSED');
    void subOf;
  });
});
