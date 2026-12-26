import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  AgoraApi,
  ArcheionApi,
  createAgoraHttpClient,
  createArcheionHttpClient,
  createHephaestusHttpClient,
  createProxenosHttpClient,
  HephaestusApi,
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
