import "server-only";

import { config } from "../config";
import type { components } from "./generated/agora-api";
import { all, call, type Page } from "./http";

/**
 * Agora's agents, councils and skills: read for the pages, and agents and
 * councils created, versioned, published and archived here. Types generated
 * from contracts/agora.openapi.yaml (`pnpm generate:api`).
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
export const listAgentVersions = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  all((cursor) =>
    call<Page<AgentVersion>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/agents/${agentId}/versions?${listQuery(cursor)}`,
      token,
    ),
  );

export const getAgent = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  call<Agent>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents/${agentId}`,
    token,
  );

export type CouncilVersion = components["schemas"]["CouncilVersionResponse"];

/** A council's versions (drafts, the published one, deprecated ones). */
export const listCouncilVersions = (
  token: string,
  organizationId: string,
  councilId: string,
) =>
  all((cursor) =>
    call<Page<CouncilVersion>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/councils/${councilId}/versions?${listQuery(cursor)}`,
      token,
    ),
  );

export const getCouncil = (
  token: string,
  organizationId: string,
  councilId: string,
) =>
  call<Council>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/councils/${councilId}`,
    token,
  );

export type Skill = components["schemas"]["SkillResponse"];
export type NewAgentVersion =
  components["schemas"]["CreateAgentVersionRequest"];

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

/** Every skill of the organization, archived ones too. */
export const listSkills = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Skill>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/skills?${listQuery(cursor)}`,
      token,
    ),
  );

/** A new agent (`agent:write`), without a version yet. */
export const createAgent = (
  token: string,
  organizationId: string,
  body: { name: string; description: string },
) =>
  call<Agent>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents`,
    token,
    {
      method: "POST",
      body,
    },
  );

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
export const archiveAgent = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  call<Agent>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/agents/${agentId}/archive`,
    token,
    { method: "POST" },
  );

/** A new council (`council:write`), without a version yet; its key is unique in the organization. */
export const createCouncil = (
  token: string,
  organizationId: string,
  body: { key: string; name: string; description: string },
) =>
  call<Council>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/councils`,
    token,
    {
      method: "POST",
      body,
    },
  );

/** A draft version of a council (`council:write`); Agora checks its agents are active and published. */
export const createCouncilVersion = (
  token: string,
  organizationId: string,
  councilId: string,
  body: components["schemas"]["CreateCouncilVersionRequest"],
) =>
  call<CouncilVersion>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/councils/${councilId}/versions`,
    token,
    { method: "POST", body },
  );

/** Publishes a draft (`council:publish`: owners and admins); the one before is deprecated. */
export const publishCouncilVersion = (
  token: string,
  organizationId: string,
  councilId: string,
  versionId: string,
) =>
  call<CouncilVersion>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/councils/${councilId}/versions/${versionId}/publish`,
    token,
    { method: "POST" },
  );

/** Archives a council (`council:write`): no new versions or sessions; it can't be undone. */
export const archiveCouncil = (
  token: string,
  organizationId: string,
  councilId: string,
) =>
  call<Council>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/councils/${councilId}/archive`,
    token,
    { method: "POST" },
  );

export type SkillEvolutionSettings =
  components["schemas"]["SkillEvolutionSettings"];
export type SkillEvolutionSettingsRequest =
  components["schemas"]["SkillEvolutionSettingsRequest"];
export type SkillCandidate = components["schemas"]["SkillCandidateResponse"];
export type SkillCandidateStatus =
  components["schemas"]["SkillCandidateStatus"];
export type SkillExtraction = components["schemas"]["SkillExtraction"];

/** Skill evolution's settings (../../docs/skill-evolution.md, Settings). */
export const getSkillEvolutionSettings = (
  token: string,
  organizationId: string,
) =>
  call<SkillEvolutionSettings>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/settings/skill-evolution`,
    token,
  );

/** Changes them (`org:manage`). */
export const setSkillEvolutionSettings = (
  token: string,
  organizationId: string,
  settings: SkillEvolutionSettingsRequest,
) =>
  call<SkillEvolutionSettings>(
    config.agoraUrl,
    `/v1/organizations/${organizationId}/settings/skill-evolution`,
    token,
    { method: "PUT", body: settings },
  );

/** The newest candidates in a status, at most 100. */
export const listSkillCandidates = async (
  token: string,
  organizationId: string,
  status: SkillCandidateStatus,
) =>
  (
    await call<Page<SkillCandidate>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/skill-candidates?status=${status}&limit=100`,
      token,
    )
  ).items;

/** The newest extractions, at most 100. */
export const listSkillExtractions = async (
  token: string,
  organizationId: string,
) =>
  (
    await call<Page<SkillExtraction>>(
      config.agoraUrl,
      `/v1/organizations/${organizationId}/skill-extractions?limit=100`,
      token,
    )
  ).items;
