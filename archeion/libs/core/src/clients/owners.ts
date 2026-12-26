/**
 * The create requests of the services that own the resources a template may
 * render (`../docs/archeion.md`, Resource types), as their own Zod schemas,
 * generated from their specs (`pnpm generate:api`), strict (the owners refuse
 * unknown properties too). Archeion only checks rendered requests against
 * them; it never calls these services.
 */
import {
  zCreateAgentRequest,
  zCreateAgentVersionRequest,
  zCreateSkillRequest,
} from './agora/generated/zod.gen.js';
import { zAutomationRequest } from './kairos/generated/zod.gen.js';
import {
  zCreateDepartmentRequest,
  zCreateProjectRequest,
  zCreateTeamRequest,
} from './polis/generated/zod.gen.js';

export const OWNER_REQUESTS = {
  polis: {
    department: zCreateDepartmentRequest.strict(),
    team: zCreateTeamRequest.strict(),
    project: zCreateProjectRequest.strict(),
  },
  agora: {
    // The agent, and its first version (published when the plan is applied).
    agent: zCreateAgentRequest
      .extend({ version: zCreateAgentVersionRequest.strict().optional() })
      .strict(),
    // A skill with its first version (`1`), which an agent version pins by
    // name: `{{ref "<skill>" "name"}}` orders the agent after it.
    skill: zCreateSkillRequest.strict(),
  },
  kairos: {
    // An automation in the plan's project (its step's `projectId`).
    automation: zAutomationRequest.strict(),
  },
} as const;

/** Resources that belong to a project: their steps carry the plan's. */
export const PROJECT_RESOURCES: Readonly<Record<string, readonly string[]>> = {
  kairos: ['automation'],
};
