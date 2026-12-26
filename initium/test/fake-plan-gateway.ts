import { ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';

import type { PlanGateway, ProvisioningPlan } from '@initium/applications';
import { ProblemException } from '@initium/core';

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
  readonly tokens: string[] = [];
  agentCopyLag = 0;
  private readonly failures = new Map<Method, ProblemException | 'down'>();

  refuse(method: Method, code: string, status = 409) {
    this.failures.set(
      method,
      new ProblemException(status, code, `refused: ${code}`),
    );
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
}
