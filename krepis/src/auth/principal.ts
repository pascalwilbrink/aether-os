import { z } from 'zod';

import {
  ORGANIZATION_ROLES,
  PROJECT_ROLES,
  type OrganizationRole,
  type ProjectRole,
} from './permissions.js';

/** Who is calling: taken from a verified Pistis access token (docs/identity.md, Tokens). */
export interface Principal {
  /** The principal's Pistis ID (a user, a service account) or a service's client ID. */
  readonly sub: string;
  readonly subType: 'user' | 'service_account' | 'service';
  /** The token's organization; null for platform tokens. */
  readonly organizationId: string | null;
  readonly organizationRoles: readonly OrganizationRole[];
  /** Explicit project grants, by project ID. */
  readonly projectRoles: Readonly<Record<string, ProjectRole>>;
  /** Task tokens: the one project the token is limited to. */
  readonly projectId: string | null;
  readonly taskId: string | null;
  /** Task tokens: the task's tree (its top-level task), for its budget (docs/pylon.md). */
  readonly taskTreeId: string | null;
  /** Task tokens: the agent and version the task runs, for budgets, keys and attribution. */
  readonly agentId: string | null;
  readonly agentVersionId: string | null;
  /**
   * Session tokens (docs/interaction.md): the session Hephaestus runs for
   * the person (`sub`), limited to its project and to reading, plus model
   * calls (`FixedPermissionEvaluator`).
   */
  readonly sessionId: string | null;
  /**
   * Service accounts' tokens from an API key naming agents
   * (docs/agent-calls.md): the only agents it may call; null for any. A
   * route's `:agentId` outside them is a 404 (`AuthGuard`).
   */
  readonly agentIds?: readonly string[] | null;
  /**
   * The API key a service account's token came from (`api_key_id`), and the
   * sessions exchanged from it: Pylon's per-key budget (docs/agent-calls.md).
   */
  readonly apiKeyId?: string | null;
  /** Who acts on the principal's behalf (token exchange). */
  readonly actor: { readonly sub: string } | null;
  /** The token's scopes (`scope`). */
  readonly scopes: readonly string[];
  /**
   * When Pistis issued the token (`iat`, seconds since the epoch), for
   * refusing tokens older than a change to the principal's access
   * (`AccessChanges`). Absent in principals made without a token.
   */
  readonly issuedAt?: number;
  /**
   * User tokens: when the person last signed in with their credentials
   * (`auth_time`, seconds since the epoch) and how (`amr`, RFC 8176:
   * `pwd`, `otp`, `mfa`, …; `docs/mfa.md`). A refresh keeps them. Absent
   * for other principals and tokens issued before Pistis set them.
   */
  readonly authTime?: number;
  readonly amr?: readonly string[];
}

const zUuid = z.uuid();

/** The Aether-os claims of an access token, after its signature was verified. */
export const zAccessTokenClaims = z
  .object({
    sub: z.string().min(1),
    sub_type: z.enum(['user', 'service_account', 'service']),
    org_id: zUuid.optional(),
    org_roles: z
      .array(
        z.enum(ORGANIZATION_ROLES as [OrganizationRole, ...OrganizationRole[]]),
      )
      .optional(),
    project_roles: z
      .record(zUuid, z.enum(PROJECT_ROLES as [ProjectRole, ...ProjectRole[]]))
      .optional(),
    project_id: zUuid.optional(),
    task_id: z.string().optional(),
    task_tree_id: zUuid.optional(),
    agent_id: zUuid.optional(),
    agent_version_id: zUuid.optional(),
    session_id: zUuid.optional(),
    agent_ids: z.array(zUuid).optional(),
    api_key_id: zUuid.optional(),
    act: z.object({ sub: z.string() }).loose().optional(),
    scope: z.string().optional(),
    iat: z.number().optional(),
    auth_time: z.number().optional(),
    amr: z.array(z.string()).optional(),
  })
  .loose()
  .refine(
    (claims) => !claims.org_id || claims.sub_type !== 'service',
    'service tokens have no organization',
  )
  .refine(
    (claims) => !claims.project_id || claims.org_id,
    'project_id needs org_id',
  )
  .refine(
    (claims) => !claims.session_id || claims.project_id,
    'session_id needs project_id',
  );

export function principalFromClaims(
  claims: z.infer<typeof zAccessTokenClaims>,
): Principal {
  return {
    sub: claims.sub,
    subType: claims.sub_type,
    organizationId: claims.org_id ?? null,
    organizationRoles: claims.org_id
      ? [...new Set(claims.org_roles ?? [])]
      : [],
    projectRoles: claims.org_id ? (claims.project_roles ?? {}) : {},
    projectId: claims.project_id ?? null,
    taskId: claims.task_id ?? null,
    taskTreeId: claims.task_tree_id ?? null,
    agentId: claims.agent_id ?? null,
    agentVersionId: claims.agent_version_id ?? null,
    sessionId: claims.session_id ?? null,
    agentIds: claims.agent_ids ?? null,
    apiKeyId: claims.api_key_id ?? null,
    actor: claims.act ? { sub: claims.act.sub } : null,
    scopes: claims.scope?.split(' ').filter(Boolean) ?? [],
    ...(claims.iat === undefined ? {} : { issuedAt: claims.iat }),
    ...(claims.sub_type === 'user' && claims.auth_time !== undefined
      ? { authTime: claims.auth_time }
      : {}),
    ...(claims.sub_type === 'user' && claims.amr !== undefined
      ? { amr: claims.amr }
      : {}),
  };
}
