/**
 * The create requests of the services that own the resources a template may
 * render (`../docs/archeion.md`, Resource types), as their own Zod schemas,
 * generated from their specs (`pnpm generate:api`). Archeion only checks
 * rendered requests against them; it never calls these services.
 */
import { zCreateAgentRequest } from './agora/generated/zod.gen.js';
import {
  zCreateDepartmentRequest,
  zCreateProjectRequest,
  zCreateTeamRequest,
} from './polis/generated/zod.gen.js';

export const OWNER_REQUESTS = {
  polis: {
    department: zCreateDepartmentRequest,
    team: zCreateTeamRequest,
    project: zCreateProjectRequest,
  },
  agora: { agent: zCreateAgentRequest },
} as const;
