import "server-only";

import { config } from "../config";
import type { components } from "./generated/agora-api";
import { all, call, type Page } from "./http";

/**
 * Agora's agents and councils, read for the dashboard (Atlas doesn't change
 * them: they're managed in Iris). Types generated from
 * contracts/agora.openapi.yaml (`pnpm generate:api`).
 */
export type Agent = components["schemas"]["AgentResponse"];
export type Council = components["schemas"]["CouncilResponse"];

const listQuery = (cursor: string | null) => {
  const search = new URLSearchParams({ limit: "100" });
  if (cursor) search.set("cursor", cursor);
  return search.toString();
};

export const listAgents = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Agent>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/agents?${listQuery(cursor)}`,
      token,
    ),
  );

export const listCouncils = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Council>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/councils?${listQuery(cursor)}`,
      token,
    ),
  );

export type AgentVersion = components["schemas"]["AgentVersionResponse"];

/** An agent's versions (drafts, the published one, deprecated ones). */
export const listAgentVersions = (token: string, organizationId: string, agentId: string) =>
  all((cursor) =>
    call<Page<AgentVersion>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/agents/${agentId}/versions?${listQuery(cursor)}`,
      token,
    ),
  );

export const getAgent = (token: string, organizationId: string, agentId: string) =>
  call<Agent>(config.agoraUrl, `/v1/organizations/${organizationId}/agents/${agentId}`, token);

export type CouncilVersion = components["schemas"]["CouncilVersionResponse"];

/** A council's versions (drafts, the published one, deprecated ones). */
export const listCouncilVersions = (token: string, organizationId: string, councilId: string) =>
  all((cursor) =>
    call<Page<CouncilVersion>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/councils/${councilId}/versions?${listQuery(cursor)}`,
      token,
    ),
  );

export const getCouncil = (token: string, organizationId: string, councilId: string) =>
  call<Council>(config.agoraUrl, `/v1/organizations/${organizationId}/councils/${councilId}`, token);

export type Skill = components["schemas"]["SkillResponse"];
export type NewAgentVersion = components["schemas"]["CreateAgentVersionRequest"];

/** The organization's active skills (for an agent version to pin). */
export const listActiveSkills = (token: string, organizationId: string) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100", status: "active" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<Skill>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/skills?${search}`,
      token,
    );
  });

/** A new agent (`agent:write`), without a version yet. */
export const createAgent = (
  token: string,
  organizationId: string,
  body: { name: string; description: string },
) =>
  call<Agent>(config.agoraUrl, `/v1/organizations/${organizationId}/agents`, token, {
    method: "POST",
    body,
  });

/** A draft version of an agent (`agent:write`); Agora checks its model, tools and skills. */
export const createAgentVersion = (
  token: string,
  organizationId: string,
  agentId: string,
  body: NewAgentVersion,
) =>
  call<AgentVersion>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents/${agentId}/versions`,
    token,
    { method: "POST", body },
  );

/** Publishes a draft (`agent:publish`: owners and admins); the one before is deprecated. */
export const publishAgentVersion = (
  token: string,
  organizationId: string,
  agentId: string,
  versionId: string,
) =>
  call<AgentVersion>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents/${agentId}/versions/${versionId}/publish`,
    token,
    { method: "POST" },
  );

/** Archives an agent (`agent:write`): no new versions or tasks; it can't be undone. */
export const archiveAgent = (token: string, organizationId: string, agentId: string) =>
  call<Agent>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents/${agentId}/archive`,
    token,
    { method: "POST" },
  );

/** Changes an agent's name and description (`agent:write`; `AGENT_ARCHIVED` for an archived one). */
export const updateAgent = (
  token: string,
  organizationId: string,
  agentId: string,
  body: components["schemas"]["UpdateAgentRequest"],
) =>
  call<Agent>(config.agoraUrl, `/v1/organizations/${organizationId}/agents/${agentId}`, token, {
    method: "PUT",
    body,
  });
