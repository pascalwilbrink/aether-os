import "server-only";

import { listAgents, listAgentVersions, type AgentVersion } from "./api/agora";

/** An active agent and the version its new tasks run (Agora). */
export interface PublishedAgent {
  id: string;
  name: string;
  version: Pick<
    AgentVersion,
    "id" | "version" | "tools" | "skills" | "policySetVersionId"
  >;
}

/**
 * Every active agent with a published version, for what uses a tool server,
 * a skill or a policy set: a call per agent, so the pages that use it say
 * which agents run what, not how often.
 */
export async function loadPublishedAgents(
  token: string,
  organizationId: string,
): Promise<PublishedAgent[]> {
  const agents = (await listAgents(token, organizationId)).filter(
    (agent) => agent.status === "active" && agent.latestVersionId,
  );
  const published = await Promise.all(
    agents.map(async (agent) => {
      const versions = await listAgentVersions(token, organizationId, agent.id);
      const version = versions.find((v) => v.status === "published");
      return version ? [{ id: agent.id, name: agent.name, version }] : [];
    }),
  );
  return published.flat().sort((a, b) => a.name.localeCompare(b.name));
}
