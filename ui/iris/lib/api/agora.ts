import "server-only";

import { config } from "../config";
import type {
  Agent,
  AgentVersion,
  AgoraSchema,
  Council,
  CouncilVersion,
  Skill,
  SkillCandidate,
  SkillCandidateRevision,
  SkillEvolutionSettings,
  SkillVersion,
  SkillExtraction,
  SkillExtractionRequest,
} from "./index";
import { call, type Page } from "./http";

const agora = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.agoraUrl, path, token, init);

// --- Agents and their versions ---

const agentsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/agents`;

export const listAgents = (token: string, organizationId: string) =>
  agora<Page<Agent>>(`${agentsOf(organizationId)}?limit=100`, token);

export const getAgent = (
  token: string,
  organizationId: string,
  agentId: string,
) => agora<Agent>(`${agentsOf(organizationId)}/${agentId}`, token);

export const createAgent = (
  token: string,
  organizationId: string,
  body: AgoraSchema<"CreateAgentRequest">,
) => agora<Agent>(agentsOf(organizationId), token, { method: "POST", body });

export const archiveAgent = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  agora<Agent>(`${agentsOf(organizationId)}/${agentId}/archive`, token, {
    method: "POST",
  });

/** Newest first. */
export const listAgentVersions = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  agora<Page<AgentVersion>>(
    `${agentsOf(organizationId)}/${agentId}/versions?limit=100`,
    token,
  );

export const createAgentVersion = (
  token: string,
  organizationId: string,
  agentId: string,
  body: AgoraSchema<"CreateAgentVersionRequest">,
) =>
  agora<AgentVersion>(
    `${agentsOf(organizationId)}/${agentId}/versions`,
    token,
    { method: "POST", body },
  );

export const publishAgentVersion = (
  token: string,
  organizationId: string,
  agentId: string,
  versionId: string,
) =>
  agora<AgentVersion>(
    `${agentsOf(organizationId)}/${agentId}/versions/${versionId}/publish`,
    token,
    {
      method: "POST",
    },
  );

/** Opens a draft for evaluation (docs/skill-evolution.md, Trial versions): Kriterion may run it. */
export const openAgentVersionTrial = (
  token: string,
  organizationId: string,
  agentId: string,
  versionId: string,
) =>
  agora<AgentVersion>(
    `${agentsOf(organizationId)}/${agentId}/versions/${versionId}/trial`,
    token,
    { method: "POST" },
  );

/** Closes a draft's trial: no new evaluation runs it. */
export const closeAgentVersionTrial = (
  token: string,
  organizationId: string,
  agentId: string,
  versionId: string,
) =>
  agora<AgentVersion>(
    `${agentsOf(organizationId)}/${agentId}/versions/${versionId}/trial/close`,
    token,
    { method: "POST" },
  );

// --- Skills (Agent Skills folders) agent versions pin ---

const skillsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/skills`;

export const listSkills = (
  token: string,
  organizationId: string,
  status?: AgoraSchema<"SkillStatus">,
) =>
  agora<Page<Skill>>(
    `${skillsOf(organizationId)}?limit=100${status ? `&status=${status}` : ""}`,
    token,
  );

export const getSkill = (
  token: string,
  organizationId: string,
  skillId: string,
) => agora<Skill>(`${skillsOf(organizationId)}/${skillId}`, token);

export const createSkill = (
  token: string,
  organizationId: string,
  body: AgoraSchema<"CreateSkillRequest">,
) => agora<Skill>(skillsOf(organizationId), token, { method: "POST", body });

export const archiveSkill = (
  token: string,
  organizationId: string,
  skillId: string,
) =>
  agora<Skill>(`${skillsOf(organizationId)}/${skillId}/archive`, token, {
    method: "POST",
  });

/** Newest first, without files. */
export const listSkillVersions = (
  token: string,
  organizationId: string,
  skillId: string,
) =>
  agora<Page<SkillVersion>>(
    `${skillsOf(organizationId)}/${skillId}/versions?limit=100`,
    token,
  );

/** With its files. */
export const getSkillVersion = (
  token: string,
  organizationId: string,
  skillId: string,
  version: number,
) =>
  agora<SkillVersion>(
    `${skillsOf(organizationId)}/${skillId}/versions/${version}`,
    token,
  );

export const createSkillVersion = (
  token: string,
  organizationId: string,
  skillId: string,
  body: AgoraSchema<"CreateSkillVersionRequest">,
) =>
  agora<SkillVersion>(
    `${skillsOf(organizationId)}/${skillId}/versions`,
    token,
    { method: "POST", body },
  );

/** Deprecates a version: new agent versions can't choose it, pinned ones keep running. */
export const deprecateSkillVersion = (
  token: string,
  organizationId: string,
  skillId: string,
  version: number,
) =>
  agora<SkillVersion>(
    `${skillsOf(organizationId)}/${skillId}/versions/${version}/deprecate`,
    token,
    { method: "POST" },
  );

/** The suite a skill's candidates are evaluated on (`null` for none). */
export const setSkillEvaluation = (
  token: string,
  organizationId: string,
  skillId: string,
  body: AgoraSchema<"SkillEvaluation">,
) =>
  agora<Skill>(`${skillsOf(organizationId)}/${skillId}/evaluation`, token, {
    method: "PUT",
    body,
  });

/** The suite every candidate for this agent is also checked on (`null` for none). */
export const setAgentEvaluation = (
  token: string,
  organizationId: string,
  agentId: string,
  body: AgoraSchema<"AgentEvaluation">,
) =>
  agora<Agent>(`${agentsOf(organizationId)}/${agentId}/evaluation`, token, {
    method: "PUT",
    body,
  });

// --- Skill candidates (docs/skill-evolution.md) ---

const candidatesOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/skill-candidates`;

export const getSkillEvolutionSettings = (
  token: string,
  organizationId: string,
) =>
  agora<SkillEvolutionSettings>(
    `/v1/organizations/${organizationId}/settings/skill-evolution`,
    token,
  );

/** Newest first; latest revisions without files. */
export const listSkillCandidates = (
  token: string,
  organizationId: string,
  filter: {
    status?: AgoraSchema<"SkillCandidateStatus">;
    skillId?: string;
    agentId?: string;
  } = {},
) => {
  const query = new URLSearchParams({ limit: "100" });
  for (const [key, value] of Object.entries(filter)) {
    if (value) query.set(key, value);
  }
  return agora<Page<SkillCandidate>>(
    `${candidatesOf(organizationId)}?${query}`,
    token,
  );
};

/** With its latest revision's files. */
export const getSkillCandidate = (
  token: string,
  organizationId: string,
  candidateId: string,
) =>
  agora<SkillCandidate>(
    `${candidatesOf(organizationId)}/${candidateId}`,
    token,
  );

/** Newest first, without files. */
export const listSkillCandidateRevisions = (
  token: string,
  organizationId: string,
  candidateId: string,
) =>
  agora<{ items: SkillCandidateRevision[] }>(
    `${candidatesOf(organizationId)}/${candidateId}/revisions`,
    token,
  );

export const getSkillCandidateRevision = (
  token: string,
  organizationId: string,
  candidateId: string,
  revision: number,
) =>
  agora<SkillCandidateRevision>(
    `${candidatesOf(organizationId)}/${candidateId}/revisions/${revision}`,
    token,
  );

export const proposeSkillCandidate = (
  token: string,
  organizationId: string,
  body: AgoraSchema<"ProposeSkillCandidateRequest">,
) =>
  agora<SkillCandidate>(candidatesOf(organizationId), token, {
    method: "POST",
    body,
  });

export const reviseSkillCandidate = (
  token: string,
  organizationId: string,
  candidateId: string,
  body: AgoraSchema<"ReviseSkillCandidateRequest">,
) =>
  agora<SkillCandidate>(
    `${candidatesOf(organizationId)}/${candidateId}/revisions`,
    token,
    { method: "POST", body },
  );

const candidateAction =
  <B>(action: string) =>
  (token: string, organizationId: string, candidateId: string, body?: B) =>
    agora<SkillCandidate>(
      `${candidatesOf(organizationId)}/${candidateId}/${action}`,
      token,
      { method: "POST", ...(body === undefined ? {} : { body }) },
    );

export const approveSkillCandidate =
  candidateAction<AgoraSchema<"ApproveSkillCandidateRequest">>("approve");
export const rejectSkillCandidate =
  candidateAction<AgoraSchema<"RejectSkillCandidateRequest">>("reject");
export const requestSkillCandidateChanges =
  candidateAction<AgoraSchema<"RequestSkillCandidateChangesRequest">>(
    "request-changes",
  );
export const withdrawSkillCandidate = candidateAction<never>("withdraw");

// --- Councils and their versions (docs/councils.md) ---

const councilsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/councils`;

export const listCouncils = (token: string, organizationId: string) =>
  agora<Page<Council>>(`${councilsOf(organizationId)}?limit=100`, token);

export const getCouncil = (
  token: string,
  organizationId: string,
  councilId: string,
) => agora<Council>(`${councilsOf(organizationId)}/${councilId}`, token);

export const createCouncil = (
  token: string,
  organizationId: string,
  body: AgoraSchema<"CreateCouncilRequest">,
) =>
  agora<Council>(councilsOf(organizationId), token, { method: "POST", body });

export const archiveCouncil = (
  token: string,
  organizationId: string,
  councilId: string,
) =>
  agora<Council>(`${councilsOf(organizationId)}/${councilId}/archive`, token, {
    method: "POST",
  });

/** Highest version first. */
export const listCouncilVersions = (
  token: string,
  organizationId: string,
  councilId: string,
) =>
  agora<Page<CouncilVersion>>(
    `${councilsOf(organizationId)}/${councilId}/versions?limit=100`,
    token,
  );

export const createCouncilVersion = (
  token: string,
  organizationId: string,
  councilId: string,
  body: AgoraSchema<"CreateCouncilVersionRequest">,
) =>
  agora<CouncilVersion>(
    `${councilsOf(organizationId)}/${councilId}/versions`,
    token,
    { method: "POST", body },
  );

export const publishCouncilVersion = (
  token: string,
  organizationId: string,
  councilId: string,
  versionId: string,
) =>
  agora<CouncilVersion>(
    `${councilsOf(organizationId)}/${councilId}/versions/${versionId}/publish`,
    token,
    { method: "POST" },
  );

/**
 * Asks the organization's curator to turn finished tasks into a skill
 * (docs/skill-evolution.md, The extraction task; `agent:write`, and
 * `task:read` in the tasks' project).
 */
export const requestSkillExtraction = (
  token: string,
  organizationId: string,
  request: SkillExtractionRequest,
) =>
  agora<SkillExtraction>(
    `/v1/organizations/${organizationId}/skill-extractions`,
    token,
    { method: "POST", body: request },
  );
