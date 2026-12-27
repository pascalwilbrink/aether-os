import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  AgoraApi,
  ArcheionApi,
  ErgonApi,
  createAgoraHttpClient,
  createArcheionHttpClient,
  createErgonHttpClient,
  createHephaestusHttpClient,
  createKairosHttpClient,
  createPistisHttpClient,
  createPolisHttpClient,
  createProxenosHttpClient,
  HephaestusApi,
  KairosApi,
  PistisApi,
  PolisApi,
  ProxenosApi,
} from '@initium/core';
import {
  isUpstreamProblem,
  UPSTREAM_OPTIONS,
  upstreamCall,
  type UpstreamOptions,
  type UpstreamService,
} from '@initium/onboarding';

import { PlanGateway, type ProvisioningPlan } from './plan-gateway.js';

type Client = ReturnType<typeof createArcheionHttpClient>;

/** `PlanGateway` over the owners' HTTP APIs, with the clients generated from their specs. */
@Injectable()
export class HttpPlanGateway extends PlanGateway {
  private readonly logger = new Logger(HttpPlanGateway.name);
  private readonly clients: Partial<Record<UpstreamService, Client>>;

  constructor(@Inject(UPSTREAM_OPTIONS) options: UpstreamOptions) {
    super();
    const timed = (
      baseUrl: string | undefined,
      create: typeof createArcheionHttpClient,
    ) =>
      baseUrl
        ? create({
            baseUrl,
            fetch: (input, init) =>
              fetch(input, {
                ...init,
                signal: AbortSignal.timeout(options.timeoutMs),
              }),
          })
        : undefined;
    this.clients = {
      Archeion: timed(options.archeionUrl, createArcheionHttpClient),
      Agora: timed(options.agoraUrl, createAgoraHttpClient),
      Hephaestus: timed(options.hephaestusUrl, createHephaestusHttpClient),
      Proxenos: timed(options.proxenosUrl, createProxenosHttpClient),
      Ergon: timed(options.ergonUrl, createErgonHttpClient),
      Polis: timed(options.polisUrl, createPolisHttpClient),
      Kairos: timed(options.kairosUrl, createKairosHttpClient),
      Pistis: timed(options.pistisUrl, createPistisHttpClient),
    };
  }

  plan(
    token: string,
    organizationId: string,
    planId: string,
  ): Promise<ProvisioningPlan> {
    return this.call('Archeion', token, (client, auth) =>
      ArcheionApi.getProvisioningPlan({
        client,
        auth,
        path: { organizationId, planId },
      }),
    );
  }

  async createAgent(
    token: string,
    organizationId: string,
    body: { name: string; description: string },
  ): Promise<string> {
    const agent = await this.call('Agora', token, (client, auth) =>
      AgoraApi.createAgent({ client, auth, path: { organizationId }, body }),
    );
    return agent.id;
  }

  async createSkill(
    token: string,
    principal: string,
    organizationId: string,
    body: { name: string; files: { path: string; content: string }[] },
  ): Promise<string> {
    try {
      const skill = await this.call('Agora', token, (client, auth) =>
        AgoraApi.createSkill({
          client,
          auth,
          path: { organizationId },
          // Checked against Agora's schema by Archeion when the plan was made.
          body: body as unknown as AgoraApi.CreateSkillRequest,
        }),
      );
      return skill.id;
    } catch (error) {
      if (!isUpstreamProblem(error, 'SKILL_ALREADY_EXISTS')) throw error;
      for (let cursor: string | undefined; ;) {
        const page = await this.call('Agora', token, (client, auth) =>
          AgoraApi.listSkills({
            client,
            auth,
            path: { organizationId },
            query: { limit: 100, ...(cursor ? { cursor } : {}) },
          }),
        );
        const made = page.items.find(
          (item) => item.name === body.name && item.createdBy === principal,
        );
        if (made) return made.id;
        if (!page.nextCursor) throw error;
        cursor = page.nextCursor;
      }
    }
  }

  createPlan(
    token: string,
    organizationId: string,
    body: ArcheionApi.CreateProvisioningPlanRequest,
    idempotencyKey: string,
  ): Promise<ProvisioningPlan> {
    return this.call('Archeion', token, (client, auth) =>
      ArcheionApi.createProvisioningPlan({
        client,
        auth,
        path: { organizationId },
        headers: { 'Idempotency-Key': idempotencyKey },
        body,
      }),
    );
  }

  async createAgentVersion(
    token: string,
    organizationId: string,
    agentId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const version = await this.call('Agora', token, (client, auth) =>
      AgoraApi.createAgentVersion({
        client,
        auth,
        path: { organizationId, agentId },
        // Checked against Agora's schema by Archeion when the plan was made.
        body: body as unknown as AgoraApi.CreateAgentVersionRequest,
      }),
    );
    return version.id;
  }

  async publishAgentVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<void> {
    await this.call('Agora', token, (client, auth) =>
      AgoraApi.publishAgentVersion({
        client,
        auth,
        path: { organizationId, agentId, versionId },
      }),
    );
  }

  async createTask(
    token: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<string> {
    const task = await this.call('Hephaestus', token, (client, auth) =>
      HephaestusApi.createTask({
        client,
        auth,
        path: { organizationId, projectId },
        headers: { 'Idempotency-Key': idempotencyKey },
        body: body as unknown as HephaestusApi.CreateTaskRequest,
      }),
    );
    return task.id;
  }

  async createRepository(
    token: string,
    organizationId: string,
    installationId: string,
    repository: { name: string; description?: string; private?: boolean },
    idempotencyKey: string,
  ): Promise<string> {
    const made = await this.call('Proxenos', token, (client, auth) =>
      ProxenosApi.createRepository({
        client,
        auth,
        path: { organizationId, installationId },
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          name: repository.name,
          description: repository.description,
          private: repository.private,
        },
      }),
    );
    return made.id;
  }

  async linkRepository(
    token: string,
    organizationId: string,
    projectId: string,
    repositoryId: string,
  ): Promise<string> {
    try {
      const link = await this.call('Proxenos', token, (client, auth) =>
        ProxenosApi.linkRepository({
          client,
          auth,
          path: { organizationId, projectId },
          body: { repositoryId },
        }),
      );
      return link.id;
    } catch (error) {
      if (!isUpstreamProblem(error, 'REPOSITORY_ALREADY_LINKED')) throw error;
      const links = await this.call('Proxenos', token, (client, auth) =>
        ProxenosApi.listRepositoryLinks({
          client,
          auth,
          path: { organizationId, projectId },
          query: { limit: 100 },
        }),
      );
      const link = links.items.find(
        (item) => item.repository.id === repositoryId,
      );
      if (!link) throw error;
      return link.id;
    }
  }

  async setupAccount(
    token: string,
    principal: string,
    organizationId: string,
    account: { name: string; description: string },
  ): Promise<string> {
    const id =
      (await this.madeAccount(
        token,
        principal,
        organizationId,
        account.name,
      )) ??
      (
        await this.call('Pistis', token, (client, auth) =>
          PistisApi.createServiceAccount({
            client,
            auth,
            path: { organizationId },
            body: account,
          }),
        )
      ).id;
    try {
      await this.call('Polis', token, (client, auth) =>
        PolisApi.createMembership({
          client,
          auth,
          path: { organizationId },
          body: {
            subjectType: 'service_account',
            subject: id,
            roles: ['member'],
          },
        }),
      );
    } catch (error) {
      if (!isUpstreamProblem(error, 'MEMBERSHIP_EXISTS')) throw error;
    }
    return id;
  }

  /** An active service account with that name that `principal` made. */
  private async madeAccount(
    token: string,
    principal: string,
    organizationId: string,
    name: string,
  ): Promise<string | null> {
    for (let cursor: string | undefined; ;) {
      const page = await this.call('Pistis', token, (client, auth) =>
        PistisApi.listServiceAccounts({
          client,
          auth,
          path: { organizationId },
          query: { limit: 100, ...(cursor ? { cursor } : {}) },
        }),
      );
      const made = page.items.find(
        (item) =>
          item.name === name &&
          item.createdBy === principal &&
          item.status === 'active',
      );
      if (made) return made.id;
      if (!page.nextCursor) return null;
      cursor = page.nextCursor;
    }
  }

  async grantProjectRole(
    token: string,
    organizationId: string,
    projectId: string,
    serviceAccountId: string,
    role: string,
  ): Promise<string> {
    try {
      const membership = await this.call('Polis', token, (client, auth) =>
        PolisApi.createProjectMembership({
          client,
          auth,
          path: { organizationId, projectId },
          body: {
            subjectType: 'service_account',
            subject: serviceAccountId,
            role: role as PolisApi.ProjectRole,
          },
        }),
      );
      return membership.id;
    } catch (error) {
      if (!isUpstreamProblem(error, 'PROJECT_MEMBERSHIP_EXISTS')) throw error;
      for (let cursor: string | undefined; ;) {
        const page = await this.call('Polis', token, (client, auth) =>
          PolisApi.listProjectMemberships({
            client,
            auth,
            path: { organizationId, projectId },
            query: { limit: 100, ...(cursor ? { cursor } : {}) },
          }),
        );
        const membership = page.items.find(
          (item) =>
            item.subjectType === 'service_account' &&
            item.subject === serviceAccountId,
        );
        if (membership) return membership.id;
        if (!page.nextCursor) throw error;
        cursor = page.nextCursor;
      }
    }
  }

  async createAutomation(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const name = (body as { name?: unknown }).name;
    for (let cursor: string | undefined; ;) {
      const page = await this.call('Kairos', token, (client, auth) =>
        KairosApi.listAutomations({
          client,
          auth,
          path: { organizationId, projectId },
          query: { limit: 100, ...(cursor ? { cursor } : {}) },
        }),
      );
      const made = page.items.find(
        (item) => item.name === name && item.createdBy === principal,
      );
      if (made) return made.id;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    const automation = await this.call('Kairos', token, (client, auth) =>
      KairosApi.createAutomation({
        client,
        auth,
        path: { organizationId, projectId },
        body: body as unknown as KairosApi.AutomationRequest,
      }),
    );
    return automation.id;
  }

  async createTaskTemplate(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const name = (body as { name?: unknown }).name;
    for (let cursor: string | undefined; ;) {
      const page = await this.call('Hephaestus', token, (client, auth) =>
        HephaestusApi.listTaskTemplates({
          client,
          auth,
          path: { organizationId },
          query: { projectId, limit: 100, ...(cursor ? { cursor } : {}) },
        }),
      );
      const made = page.items.find(
        (item) =>
          item.projectId === projectId &&
          item.name === name &&
          item.createdBy === principal &&
          item.status === 'active',
      );
      if (made) return made.id;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    const template = await this.call('Hephaestus', token, (client, auth) =>
      HephaestusApi.createTaskTemplate({
        client,
        auth,
        path: { organizationId },
        body: {
          ...body,
          projectId,
        } as unknown as HephaestusApi.CreateTaskTemplateRequest,
      }),
    );
    return template.id;
  }

  async createWorkTemplate(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const name = (body as { name?: unknown }).name;
    for (let cursor: string | undefined; ;) {
      const page = await this.call('Ergon', token, (client, auth) =>
        ErgonApi.listWorkTemplates({
          client,
          auth,
          path: { organizationId },
          query: { projectId, limit: 100, ...(cursor ? { cursor } : {}) },
        }),
      );
      const made = page.items.find(
        (item) =>
          item.projectId === projectId &&
          item.name === name &&
          item.createdBy.sub === principal,
      );
      if (made) return made.id;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    const template = await this.call('Ergon', token, (client, auth) =>
      ErgonApi.createWorkTemplate({
        client,
        auth,
        path: { organizationId },
        body: { ...body, projectId } as unknown as ErgonApi.WorkTemplateRequest,
      }),
    );
    return template.id;
  }

  private call<T>(
    service: UpstreamService,
    token: string,
    request: (
      client: Client,
      auth: () => string,
    ) => Promise<{ data?: T; error?: unknown; response?: Response }>,
  ): Promise<T> {
    const client = this.clients[service];
    if (!client) {
      return Promise.reject(
        new ServiceUnavailableException(
          `${service} isn't configured here: plans can't be applied.`,
        ),
      );
    }
    return upstreamCall(
      service,
      () => request(client, () => token),
      this.logger,
    );
  }
}
