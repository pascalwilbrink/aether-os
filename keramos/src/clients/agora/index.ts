import { answer } from '../problem.js';
import { createClient } from './generated/client/index.js';
import {
  archiveAgent,
  createAgent,
  createAgentVersion,
  deprecateAgentVersion,
  getAgent,
  listAgents,
  listAgentVersions,
  publishAgentVersion,
} from './generated/sdk.gen.js';
import type {
  AgentResponse,
  AgentVersionResponse,
  CreateAgentRequest,
  CreateAgentVersionRequest,
} from './generated/types.gen.js';

/**
 * Agora's HTTP API, generated from ../contracts/agora.openapi.yaml
 * (`pnpm generate:api`, never edited by hand): agents and their versions.
 * Every call takes the organization's token.
 */
export type Agent = AgentResponse;
export type AgentVersion = AgentVersionResponse;
export type NewAgent = CreateAgentRequest;
export type NewAgentVersion = CreateAgentVersionRequest;

export interface Agora {
  /** The organization's agents, every cursor followed. */
  agents(token: string, organizationId: string): Promise<Agent[]>;
  agent(token: string, organizationId: string, agentId: string): Promise<Agent>;
  createAgent(
    token: string,
    organizationId: string,
    request: NewAgent,
  ): Promise<Agent>;
  /** An agent's versions, every cursor followed. */
  versions(
    token: string,
    organizationId: string,
    agentId: string,
  ): Promise<AgentVersion[]>;
  /** A new draft version; Agora checks it (models, tools, skills, policy). */
  createVersion(
    token: string,
    organizationId: string,
    agentId: string,
    request: NewAgentVersion,
  ): Promise<AgentVersion>;
  publishVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersion>;
  deprecateVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersion>;
  /** Archives the agent, as of the version read (`If-Match`). */
  archiveAgent(
    token: string,
    organizationId: string,
    agentId: string,
    version: number,
  ): Promise<Agent>;
}

export class HttpAgora implements Agora {
  constructor(private readonly url: string) {}

  private client(token: string) {
    return createClient({ baseUrl: this.url, auth: token });
  }

  async agents(token: string, organizationId: string): Promise<Agent[]> {
    const client = this.client(token);
    const items: Agent[] = [];
    let cursor: string | undefined;
    do {
      const page = await answer('Agora', this.url, () =>
        listAgents({
          client,
          path: { organizationId },
          query: { limit: 100, cursor },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }

  agent(token: string, organizationId: string, agentId: string) {
    return answer('Agora', this.url, () =>
      getAgent({
        client: this.client(token),
        path: { organizationId, agentId },
      }),
    );
  }

  createAgent(token: string, organizationId: string, request: NewAgent) {
    return answer('Agora', this.url, () =>
      createAgent({
        client: this.client(token),
        path: { organizationId },
        body: request,
      }),
    );
  }

  async versions(
    token: string,
    organizationId: string,
    agentId: string,
  ): Promise<AgentVersion[]> {
    const client = this.client(token);
    const items: AgentVersion[] = [];
    let cursor: string | undefined;
    do {
      const page = await answer('Agora', this.url, () =>
        listAgentVersions({
          client,
          path: { organizationId, agentId },
          query: { limit: 100, cursor },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }

  createVersion(
    token: string,
    organizationId: string,
    agentId: string,
    request: NewAgentVersion,
  ) {
    return answer('Agora', this.url, () =>
      createAgentVersion({
        client: this.client(token),
        path: { organizationId, agentId },
        body: request,
      }),
    );
  }

  publishVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ) {
    return answer('Agora', this.url, () =>
      publishAgentVersion({
        client: this.client(token),
        path: { organizationId, agentId, versionId },
      }),
    );
  }

  deprecateVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ) {
    return answer('Agora', this.url, () =>
      deprecateAgentVersion({
        client: this.client(token),
        path: { organizationId, agentId, versionId },
      }),
    );
  }

  archiveAgent(
    token: string,
    organizationId: string,
    agentId: string,
    version: number,
  ) {
    return answer('Agora', this.url, () =>
      archiveAgent({
        client: this.client(token),
        path: { organizationId, agentId },
        headers: { 'If-Match': `"${version}"` },
      }),
    );
  }
}
