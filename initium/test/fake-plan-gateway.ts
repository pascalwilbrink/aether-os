import { ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';

import type {
  PlanGateway,
  ProvisioningPlan,
  VersionedKind,
} from '@initium/applications';
import { ProblemException, type ArcheionApi } from '@initium/core';

type Method = Exclude<keyof PlanGateway, 'plan'>;

/**
 * Archeion, Agora, Hephaestus and Proxenos as a plan application calls
 * them: plans the test adds, agents and versions, tasks per idempotency
 * key, repository links. `refuse(method, code)` refuses the next call,
 * `down(method)` makes it not answer; `agentCopyLag` tasks are refused
 * `404` first, as Hephaestus is before its copy of a new agent.
 */
export class FakePlanGateway implements PlanGateway {
  readonly plans = new Map<string, ProvisioningPlan>();
  readonly agents: { id: string; name: string; description: string }[] = [];
  readonly versions: {
    id: string;
    agentId: string;
    body: Record<string, unknown>;
    published: boolean;
  }[] = [];
  readonly tasks = new Map<
    string,
    { id: string; projectId: string; body: Record<string, unknown> }
  >();
  readonly links: { id: string; projectId: string; repositoryId: string }[] =
    [];
  /** Repositories `createRepository` made, by idempotency key. */
  readonly repositories = new Map<
    string,
    { id: string; installationId: string; name: string; private?: boolean }
  >();
  readonly roles: {
    id: string;
    projectId: string;
    serviceAccountId: string;
    role: string;
  }[] = [];
  readonly automations: {
    id: string;
    projectId: string;
    createdBy: string;
    body: Record<string, unknown>;
  }[] = [];
  /** Task templates (Hephaestus) and work templates (Ergon) made. */
  readonly templates: {
    id: string;
    kind: 'task' | 'work';
    projectId: string;
    createdBy: string;
    body: Record<string, unknown>;
  }[] = [];
  readonly skills: {
    id: string;
    name: string;
    createdBy: string;
    body: Record<string, unknown>;
  }[] = [];
  /** Councils, workflows and policy sets made, and their versions. */
  readonly versioned: {
    id: string;
    kind: VersionedKind;
    projectId: string | null;
    createdBy: string;
    body: Record<string, unknown>;
    versions: {
      id: string;
      body: Record<string, unknown>;
      published: boolean;
    }[];
  }[] = [];
  /** Polis's persons by Pistis user. */
  readonly persons = new Map<string, string>();
  /** Knowledge resources made in Episteme. */
  readonly knowledge: {
    id: string;
    projectId: string;
    createdBy: string;
    body: Record<string, unknown>;
  }[] = [];
  /** Service accounts `setupAccount` made, and their organization memberships. */
  readonly accounts: {
    id: string;
    name: string;
    createdBy: string;
    member: boolean;
  }[] = [];
  /** A kit version's steps after the project, for `createPlan` (as Archeion composes them). */
  readonly kitSteps = new Map<string, ProvisioningPlan['steps']>();
  /** Plans `createPlan` made, by idempotency key, with the body asked for. */
  readonly madePlans = new Map<
    string,
    { plan: ProvisioningPlan; body: Record<string, unknown> }
  >();
  readonly tokens: string[] = [];
  agentCopyLag = 0;
  private readonly failures = new Map<Method, ProblemException | 'down'>();

  refuse(method: Method, code: string, status = 409) {
    this.failures.set(
      method,
      new ProblemException(status, code, `refused: ${code}`),
    );
  }

  failuresCleared() {
    this.failures.clear();
  }

  down(method: Method) {
    this.failures.set(method, 'down');
  }

  add(plan: ProvisioningPlan) {
    this.plans.set(plan.id, plan);
  }

  plan(
    token: string,
    organizationId: string,
    planId: string,
  ): Promise<ProvisioningPlan> {
    this.tokens.push(token);
    const plan = this.plans.get(planId);
    return plan && plan.organizationId === organizationId
      ? Promise.resolve(plan)
      : Promise.reject(new NotFoundException(`Plan ${planId} not found`));
  }

  createAgent(
    token: string,
    _organizationId: string,
    body: { name: string; description: string },
  ): Promise<string> {
    return this.run('createAgent', token, () => {
      const agent = { id: randomUUID(), ...body };
      this.agents.push(agent);
      return agent.id;
    });
  }

  createSkill(
    token: string,
    principal: string,
    _organizationId: string,
    body: { name: string; files: { path: string; content: string }[] },
  ): Promise<string> {
    return this.run('createSkill', token, () => {
      const existing = this.skills.find((s) => s.name === body.name);
      if (existing && existing.createdBy === principal) return existing.id;
      if (existing) {
        throw new ProblemException(
          409,
          'SKILL_ALREADY_EXISTS',
          `The organization already has a skill named ${body.name}.`,
        );
      }
      const skill = {
        id: randomUUID(),
        name: body.name,
        createdBy: principal,
        body,
      };
      this.skills.push(skill);
      return skill.id;
    });
  }

  createPlan(
    token: string,
    organizationId: string,
    body: ArcheionApi.CreateProvisioningPlanRequest,
    idempotencyKey: string,
  ): Promise<ProvisioningPlan> {
    return this.run('createPlan', token, () => {
      const made = this.madePlans.get(idempotencyKey);
      if (made) return made.plan;
      const versionId = body.source.versionId as string;
      const kit = this.kitSteps.get(versionId);
      if (!kit) {
        throw new ProblemException(404, 'HTTP_404', `No version ${versionId}`);
      }
      const plan = {
        id: randomUUID(),
        organizationId,
        source: {
          kind: 'starter-kit',
          itemId: randomUUID(),
          versionId,
          name: 'kit',
          version: '1.0.0',
          status: 'published',
        },
        parameters: body.parameters ?? {},
        projectId: null,
        steps: [
          {
            key: 'project',
            origin: '',
            service: 'polis',
            type: 'project',
            request: {
              name: body.project?.name,
              slug: body.project?.slug,
              description: body.project?.description ?? '',
              ...(body.project?.departmentId
                ? { departmentId: body.project.departmentId }
                : {}),
            },
            dependsOn: [],
            projectId: null,
          },
          // Archeion's setupAgent step, before the steps that need it.
          ...(body.setupAgent
            ? [
                {
                  key: 'setupAgent',
                  origin: 'setup-agent@1.0.0',
                  service: 'agora',
                  type: 'agent',
                  request: {
                    name: 'Setup agent',
                    description:
                      'Finishes setting up what a starter kit wrote.',
                    version: {
                      instructions: 'Set it up.',
                      model: {
                        provider: body.setupAgent.parameters?.modelProvider,
                        model: body.setupAgent.parameters?.model,
                      },
                    },
                  },
                  dependsOn: [],
                  projectId: null,
                },
              ]
            : []),
          ...kit,
        ],
        files: [],
        inputsSha256: 'a'.repeat(64),
        outputSha256: 'b'.repeat(64),
        createdBy: 'someone',
        createdAt: new Date().toISOString(),
      } as unknown as ProvisioningPlan;
      this.plans.set(plan.id, plan);
      this.madePlans.set(idempotencyKey, {
        plan,
        body: body as Record<string, unknown>,
      });
      return plan;
    });
  }

  createAgentVersion(
    token: string,
    _organizationId: string,
    agentId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createAgentVersion', token, () => {
      const version = { id: randomUUID(), agentId, body, published: false };
      this.versions.push(version);
      return version.id;
    });
  }

  publishAgentVersion(
    token: string,
    _organizationId: string,
    _agentId: string,
    versionId: string,
  ): Promise<void> {
    return this.run('publishAgentVersion', token, () => {
      const version = this.versions.find((v) => v.id === versionId);
      if (version) version.published = true;
    });
  }

  createTask(
    token: string,
    _organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<string> {
    return this.run('createTask', token, () => {
      if (this.agentCopyLag > 0) {
        this.agentCopyLag -= 1;
        throw new ProblemException(404, 'HTTP_404', 'Agent not found');
      }
      const existing = this.tasks.get(idempotencyKey);
      if (existing) return existing.id;
      const task = { id: randomUUID(), projectId, body };
      this.tasks.set(idempotencyKey, task);
      return task.id;
    });
  }

  createRepository(
    token: string,
    _organizationId: string,
    installationId: string,
    repository: { name: string; description?: string; private?: boolean },
    idempotencyKey: string,
  ): Promise<string> {
    return this.run('createRepository', token, () => {
      const existing = this.repositories.get(idempotencyKey);
      if (existing) return existing.id;
      const made = {
        id: randomUUID(),
        installationId,
        name: repository.name,
        private: repository.private,
      };
      this.repositories.set(idempotencyKey, made);
      return made.id;
    });
  }

  linkRepository(
    token: string,
    _organizationId: string,
    projectId: string,
    repositoryId: string,
  ): Promise<string> {
    return this.run('linkRepository', token, () => {
      const existing = this.links.find(
        (l) => l.projectId === projectId && l.repositoryId === repositoryId,
      );
      if (existing) return existing.id;
      const link = { id: randomUUID(), projectId, repositoryId };
      this.links.push(link);
      return link.id;
    });
  }

  grantProjectRole(
    token: string,
    _organizationId: string,
    projectId: string,
    serviceAccountId: string,
    role: string,
  ): Promise<string> {
    return this.run('grantProjectRole', token, () => {
      const existing = this.roles.find(
        (r) =>
          r.projectId === projectId && r.serviceAccountId === serviceAccountId,
      );
      if (existing) return existing.id;
      const granted = { id: randomUUID(), projectId, serviceAccountId, role };
      this.roles.push(granted);
      return granted.id;
    });
  }

  createAutomation(
    token: string,
    principal: string,
    _organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createAutomation', token, () => {
      const existing = this.automations.find(
        (a) =>
          a.projectId === projectId &&
          a.createdBy === principal &&
          a.body.name === body.name,
      );
      if (existing) return existing.id;
      const made = { id: randomUUID(), projectId, createdBy: principal, body };
      this.automations.push(made);
      return made.id;
    });
  }

  createTaskTemplate(
    token: string,
    principal: string,
    _organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createTaskTemplate', token, () =>
      this.template('task', principal, projectId, body),
    );
  }

  createWorkTemplate(
    token: string,
    principal: string,
    _organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createWorkTemplate', token, () =>
      this.template('work', principal, projectId, body),
    );
  }

  /** One with the name `principal` made in the project is taken over. */
  private template(
    kind: 'task' | 'work',
    principal: string,
    projectId: string,
    body: Record<string, unknown>,
  ): string {
    const existing = this.templates.find(
      (t) =>
        t.kind === kind &&
        t.projectId === projectId &&
        t.createdBy === principal &&
        t.body.name === body.name,
    );
    if (existing) return existing.id;
    const made = {
      id: randomUUID(),
      kind,
      projectId,
      createdBy: principal,
      body,
    };
    this.templates.push(made);
    return made.id;
  }

  createVersioned(
    token: string,
    principal: string,
    _organizationId: string,
    kind: VersionedKind,
    projectId: string | null,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createVersioned', token, () => {
      const existing = this.versioned.find(
        (v) =>
          v.kind === kind &&
          v.projectId === projectId &&
          v.createdBy === principal &&
          (kind === 'council'
            ? v.body.key === body.key
            : v.body.name === body.name),
      );
      if (existing) return existing.id;
      const made = {
        id: randomUUID(),
        kind,
        projectId,
        createdBy: principal,
        body,
        versions: [],
      };
      this.versioned.push(made);
      return made.id;
    });
  }

  createVersionOf(
    token: string,
    _organizationId: string,
    _kind: VersionedKind,
    _projectId: string | null,
    resourceId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createVersionOf', token, () => {
      const version = { id: randomUUID(), body, published: false };
      this.versionedById(resourceId).versions.push(version);
      return version.id;
    });
  }

  publishVersionOf(
    token: string,
    _organizationId: string,
    _kind: VersionedKind,
    _projectId: string | null,
    resourceId: string,
    versionId: string,
  ): Promise<void> {
    return this.run('publishVersionOf', token, () => {
      const version = this.versionedById(resourceId).versions.find(
        (v) => v.id === versionId,
      );
      if (!version) {
        throw new ProblemException(404, 'HTTP_404', 'No such version');
      }
      version.published = true;
    });
  }

  personOf(
    token: string,
    _organizationId: string,
    userId: string,
  ): Promise<string | null> {
    return this.run('personOf', token, () => this.persons.get(userId) ?? null);
  }

  createKnowledgeResource(
    token: string,
    principal: string,
    _organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    return this.run('createKnowledgeResource', token, () => {
      const existing = this.knowledge.find(
        (k) =>
          k.projectId === projectId &&
          k.createdBy === principal &&
          k.body.title === body.title,
      );
      if (existing) return existing.id;
      const made = { id: randomUUID(), projectId, createdBy: principal, body };
      this.knowledge.push(made);
      return made.id;
    });
  }

  private versionedById(id: string) {
    const found = this.versioned.find((v) => v.id === id);
    if (!found) throw new ProblemException(404, 'HTTP_404', 'Not found');
    return found;
  }

  private run<T>(method: Method, token: string, call: () => T): Promise<T> {
    this.tokens.push(token);
    const failure = this.failures.get(method);
    if (failure) {
      this.failures.delete(method);
      return Promise.reject(
        failure === 'down'
          ? new ServiceUnavailableException(`${method} didn't answer`)
          : failure,
      );
    }
    try {
      return Promise.resolve(call());
    } catch (error) {
      return Promise.reject(error);
    }
  }

  setupAccount(
    token: string,
    principal: string,
    _organizationId: string,
    account: { name: string; description: string },
  ): Promise<string> {
    return this.run('setupAccount', token, () => {
      const made =
        this.accounts.find(
          (a) => a.name === account.name && a.createdBy === principal,
        ) ??
        this.accounts[
          this.accounts.push({
            id: randomUUID(),
            name: account.name,
            createdBy: principal,
            member: false,
          }) - 1
        ];
      made.member = true;
      return made.id;
    });
  }
}
