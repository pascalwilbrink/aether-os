/**
 * The create requests of the services that own the resources a template may
 * render (`../docs/archeion.md`, Resource types), as their own Zod schemas,
 * generated from their specs (`pnpm generate:api`), strict (the owners refuse
 * unknown properties too). Archeion only checks rendered requests against
 * them; it never calls these services.
 */
import { z } from 'zod';

import {
  zCreateAgentRequest,
  zCreateAgentVersionRequest,
  zCreateCouncilRequest,
  zCreateCouncilVersionRequest,
  zCreateSkillRequest,
} from './agora/generated/zod.gen.js';
import { zKnowledgeResourceCreateRequest } from './episteme/generated/zod.gen.js';
import { zWorkTemplateRequest } from './ergon/generated/zod.gen.js';
import { zTaskTemplateContent } from './hephaestus/generated/zod.gen.js';
import {
  zAutomationRequest,
  zWorkflowRequest,
  zWorkflowVersionRequest,
} from './kairos/generated/zod.gen.js';
import {
  zCreateDepartmentRequest,
  zCreateProjectRequest,
  zCreateTeamRequest,
} from './polis/generated/zod.gen.js';
import {
  zCreatePolicySetRequest,
  zPolicySetVersionRequest,
} from './themis/generated/zod.gen.js';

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
    // A council and its first version (published when the plan is applied):
    // its facilitator and members the plan's agents, `{{ref "lead" "id"}}`.
    council: zCreateCouncilRequest
      .extend({ version: zCreateCouncilVersionRequest.strict().optional() })
      .strict(),
  },
  kairos: {
    // An automation in the plan's project (its step's `projectId`).
    automation: zAutomationRequest.strict(),
    // A workflow in the plan's project and its first version (published
    // when the plan is applied); an automation starts it with
    // `{{ref "review" "id"}}`.
    workflow: zWorkflowRequest
      .extend({ version: zWorkflowVersionRequest.strict().optional() })
      .strict(),
  },
  themis: {
    // A policy set and its first version (checked by OPA and published when
    // the plan is applied). A `project` set is the plan's project's (its
    // step's `projectId`, put in the request); an agent version pins an
    // `agent` set's with `{{ref "guard" "versionId"}}`.
    'policy-set': zCreatePolicySetRequest
      .omit({ projectId: true })
      .extend({ version: zPolicySetVersionRequest.strict().optional() })
      .strict(),
  },
  episteme: {
    // A knowledge resource of the plan's project, its first version a draft
    // that people review and publish; the person applying the plan is its
    // owner steward (Initium adds them), so the request names none.
    resource: zKnowledgeResourceCreateRequest
      .omit({ projectId: true, departmentId: true, stewards: true })
      .strict(),
  },
  hephaestus: {
    // A task template in the plan's project (its step's `projectId`, put in
    // the request when it's applied): its first version, a task's fields
    // and, say, a scaffold every task from it starts with.
    'task-template': zTaskTemplateContent
      .extend({
        name: z.string().min(1).max(200),
        description: z.string().max(2000).optional(),
      })
      .strict(),
  },
  ergon: {
    // A work template in the plan's project, likewise.
    'work-template': zWorkTemplateRequest.omit({ projectId: true }).strict(),
  },
} as const;

/** Resources that belong to a project: their steps carry the plan's. */
export const PROJECT_RESOURCES: Readonly<Record<string, readonly string[]>> = {
  kairos: ['automation', 'workflow'],
  hephaestus: ['task-template'],
  ergon: ['work-template'],
  episteme: ['resource'],
};

/**
 * Whether a rendered resource goes in the plan's project: the types above,
 * and a policy set whose `scope` is `project`.
 */
export function inPlanProject(
  service: string,
  type: string,
  request: Record<string, unknown>,
): boolean {
  if (service === 'themis' && type === 'policy-set') {
    return request.scope === 'project';
  }
  return PROJECT_RESOURCES[service]?.includes(type) ?? false;
}
