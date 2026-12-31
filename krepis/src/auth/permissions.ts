/**
 * The one role → permission table of Aether-os (docs/identity.md,
 * Permissions). Every service checks permissions through Krepis against
 * this table; services never keep their own role checks.
 */

export type OrganizationRole = 'owner' | 'admin' | 'member' | 'viewer';
/** Granted project roles; `admin` only comes from the organization role. */
export type ProjectRole = 'admin' | 'approver' | 'editor' | 'viewer';

export const ORGANIZATION_ROLES: readonly OrganizationRole[] = [
  'owner',
  'admin',
  'member',
  'viewer',
];
export const PROJECT_ROLES: readonly ProjectRole[] = [
  'admin',
  'approver',
  'editor',
  'viewer',
];

const ORGANIZATION_PERMISSIONS = {
  'org:read': ['owner', 'admin', 'member', 'viewer'],
  'org:manage': ['owner', 'admin'],
  // Deleting the organization (docs/deletion.md), and cancelling it.
  'org:delete': ['owner'],
  // Exporting everything the organization keeps (docs/export.md).
  'org:export': ['owner'],
  'idp:manage': ['owner'],
  'member:read': ['owner', 'admin', 'member', 'viewer'],
  'member:manage': ['owner', 'admin'],
  'service-account:manage': ['owner', 'admin'],
  'project:create': ['owner', 'admin', 'member'],
  'agent:read': ['owner', 'admin', 'member', 'viewer'],
  'agent:write': ['owner', 'admin', 'member'],
  'agent:publish': ['owner', 'admin'],
  // Councils in Agora (docs/councils.md): the same roles as agents.
  'council:read': ['owner', 'admin', 'member', 'viewer'],
  'council:write': ['owner', 'admin', 'member'],
  'council:publish': ['owner', 'admin'],
  'org:task-template:manage': ['owner', 'admin'],
  'org:policy:write': ['owner', 'admin'],
  // Kriterion's evaluators (kriterion/CLAUDE.md): writing, publishing and
  // archiving them.
  'org:evaluator:write': ['owner', 'admin'],
  'org:secret:write': ['owner', 'admin'],
  // Organization-wide project knowledge in Seshat (docs/knowledge.md).
  'org:knowledge:write': ['owner', 'admin'],
  // Work outside any project in Ergon (ergon/CLAUDE.md): reading it, and
  // creating, changing, assigning and transitioning it.
  'org:work:read': ['owner', 'admin', 'member', 'viewer'],
  'org:work:write': ['owner', 'admin', 'member'],
  // The organization's governed knowledge in Episteme (episteme/CLAUDE.md):
  // reading it, drafting and submitting versions, deciding reviews (people
  // only), publishing and archiving (people only), and managing stewards,
  // scopes and metadata.
  'org:knowledge:read': ['owner', 'admin', 'member', 'viewer'],
  'org:knowledge:draft': ['owner', 'admin', 'member'],
  'org:knowledge:review': ['owner', 'admin', 'member'],
  'org:knowledge:publish': ['owner', 'admin'],
  'org:knowledge:govern': ['owner', 'admin'],
  // The organization's audit log in Mnemon (docs/audit.md): reading it.
  'org:audit:read': ['owner', 'admin'],
  // Agent outcomes across the organization in Kriterion (docs/outcomes.md).
  'org:insights:read': ['owner', 'admin'],
  // Templates and starter kits in Archeion (docs/archeion.md): every member
  // reads the catalog, members write drafts, owners and admins publish.
  'org:template:read': ['owner', 'admin', 'member', 'viewer'],
  'org:template:write': ['owner', 'admin', 'member'],
  'org:template:publish': ['owner', 'admin'],
  'org:meeting:read': ['owner', 'admin', 'member', 'viewer'],
  'org:meeting:write': ['owner', 'admin', 'member'],
  'org:meeting:settings': ['owner', 'admin'],
} as const satisfies Record<string, readonly OrganizationRole[]>;

const PROJECT_PERMISSIONS = {
  'project:read': ['admin', 'approver', 'editor', 'viewer'],
  'project:manage': ['admin'],
  'project-member:manage': ['admin'],
  'automation:read': ['admin', 'approver', 'editor', 'viewer'],
  'automation:manage': ['admin'],
  'policy:write': ['admin'],
  'secret:write': ['admin'],
  'task-template:manage': ['admin'],
  'task:read': ['admin', 'approver', 'editor', 'viewer'],
  'task:create': ['admin', 'approver', 'editor'],
  'task:cancel': ['admin', 'approver', 'editor'],
  'task:approve': ['admin', 'approver'],
  'workspace:read': ['admin', 'approver', 'editor', 'viewer'],
  'workspace:manage': ['admin', 'approver', 'editor'],
  // Files in Loculus (docs/files.md): reading them, and uploading or deleting.
  'file:read': ['admin', 'approver', 'editor', 'viewer'],
  'file:write': ['admin', 'approver', 'editor'],
  // Project knowledge in Seshat (docs/knowledge.md): reading it, writing
  // items and documents (agents only propose), and accepting proposals
  // (people only, like task:approve).
  'knowledge:read': ['admin', 'approver', 'editor', 'viewer'],
  'knowledge:write': ['admin', 'approver', 'editor'],
  // Proposing an item for someone to accept (Seshat's POST …/items): what
  // writers may do, and the one write a session token may make (an agent in
  // a session, e.g. a council's decision; docs/councils.md).
  'knowledge:propose': ['admin', 'approver', 'editor'],
  'knowledge:approve': ['admin', 'approver'],
  // Model calls and embeddings through Pylon (docs/pylon.md); task tokens.
  'model:invoke': ['admin', 'approver', 'editor'],
  // A short-lived token for a linked repository (Proxenos); only task tokens.
  'repository:token': ['admin', 'approver', 'editor'],
  // Starting and using sessions with agents (copilot, voice, councils:
  // docs/interaction.md); a session token's model calls rest on it.
  'session:use': ['admin', 'approver', 'editor', 'viewer'],
  // Calling the project's agents from an organization's own systems, with a
  // service account's API key (docs/agent-calls.md); its sessions' model
  // calls rest on it, so it goes with model:invoke.
  'agent:invoke': ['admin', 'approver', 'editor'],
  // A project's work items in Ergon (ergon/CLAUDE.md): reading them, and
  // creating, changing, assigning and transitioning them.
  'work:read': ['admin', 'approver', 'editor', 'viewer'],
  'work:write': ['admin', 'approver', 'editor'],
  'meeting:read': ['admin', 'approver', 'editor', 'viewer'],
  'meeting:manage': ['admin', 'approver', 'editor'],
} as const satisfies Record<string, readonly ProjectRole[]>;

/**
 * Platform permissions: what a platform service (`sub_type: service`, no
 * organization) may do with its own token, granted per service as scopes by
 * Pistis (its client's allowed scopes). Never held by users or service
 * accounts.
 */
export const PLATFORM_PERMISSIONS = [
  'platform:read',
  'platform:manage',
  // Embeddings through Pylon charged to a project (Seshat; docs/pylon.md).
  'model:invoke',
  // Organization files in Loculus, outside any project (Episteme's attachments).
  'files:manage',
] as const;

export type OrganizationPermission = keyof typeof ORGANIZATION_PERMISSIONS;
export type ProjectPermission = keyof typeof PROJECT_PERMISSIONS;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];
export type Permission = OrganizationPermission | ProjectPermission;

export function isProjectPermission(
  permission: Permission,
): permission is ProjectPermission {
  return permission in PROJECT_PERMISSIONS;
}

/** Whether any of the organization roles grants the permission. */
export function organizationRolesGrant(
  roles: readonly OrganizationRole[],
  permission: OrganizationPermission,
): boolean {
  const allowed: readonly OrganizationRole[] =
    ORGANIZATION_PERMISSIONS[permission];
  return roles.some((role) => allowed.includes(role));
}

/** Whether the project role grants the permission. */
export function projectRoleGrants(
  role: ProjectRole | null,
  permission: ProjectPermission,
): boolean {
  const allowed: readonly ProjectRole[] = PROJECT_PERMISSIONS[permission];
  return role !== null && allowed.includes(role);
}

/** The highest project role an organization role allows (docs/identity.md, the cap). */
export function projectRoleCap(
  roles: readonly OrganizationRole[],
): ProjectRole | null {
  if (roles.includes('owner') || roles.includes('admin')) {
    return 'admin';
  }
  if (roles.includes('member')) {
    return 'approver';
  }
  return roles.includes('viewer') ? 'viewer' : null;
}

/**
 * The project role that counts: `admin` for organization owners and admins,
 * otherwise the explicit grant capped by the organization role, so a stale
 * or inconsistent token can't escalate. `admin` can't be granted explicitly.
 */
export function effectiveProjectRole(
  organizationRoles: readonly OrganizationRole[],
  granted: ProjectRole | undefined,
): ProjectRole | null {
  const cap = projectRoleCap(organizationRoles);
  if (cap === 'admin') {
    return 'admin';
  }
  if (!cap || !granted || granted === 'admin') {
    return null;
  }
  return PROJECT_ROLES.indexOf(granted) >= PROJECT_ROLES.indexOf(cap)
    ? granted
    : cap;
}

/**
 * The table as data, for reading it out (Polis's `GET /v1/roles`, shown in
 * Atlas's Roles & permissions page): which roles grant each permission.
 */
export const ORGANIZATION_PERMISSION_ROLES: Readonly<
  Record<OrganizationPermission, readonly OrganizationRole[]>
> = ORGANIZATION_PERMISSIONS;
export const PROJECT_PERMISSION_ROLES: Readonly<
  Record<ProjectPermission, readonly ProjectRole[]>
> = PROJECT_PERMISSIONS;

/** What each role is for, in a sentence. */
export const ORGANIZATION_ROLE_DESCRIPTIONS: Readonly<
  Record<OrganizationRole, string>
> = {
  owner:
    'Everything an admin can do, and the organization’s sign-in settings; only owners make other owners. An organization always keeps one.',
  admin:
    'Manages the organization: its people, teams, departments, access, service accounts, policies, secrets and governed knowledge. Admin of every project.',
  member:
    'Works in the organization: creates projects and agents, writes work and knowledge drafts. In a project, at most an approver.',
  viewer: 'Reads the organization and, in a project, at most reads it.',
};

export const PROJECT_ROLE_DESCRIPTIONS: Readonly<Record<ProjectRole, string>> =
  {
    admin:
      'Manages the project, who works in it, its automations, policies, secrets and templates. Only organization owners and admins hold it.',
    approver:
      'An editor who also approves tasks’ results and accepts proposed knowledge.',
    editor:
      'Creates and cancels tasks, works on work items, writes knowledge and files, uses sessions.',
    viewer: 'Reads the project and uses sessions with its agents.',
  };

/**
 * What each permission allows, in a sentence. Typed over every permission,
 * so a permission added to the table without one doesn't compile.
 */
export const PERMISSION_DESCRIPTIONS: Readonly<Record<Permission, string>> = {
  'org:read': 'Read the organization and its projects.',
  'org:manage':
    'Change the organization, its departments, teams and agent placements.',
  'org:delete':
    'Delete the organization (after a grace period), or cancel its deletion.',
  'org:export':
    'Export everything the organization keeps, and download its exports.',
  'idp:manage': 'Change how the organization signs in (identity providers).',
  'member:read': 'See who is in the organization and with which role.',
  'member:manage':
    'Add people, invite them, change and remove their organization roles.',
  'service-account:manage':
    'Create, disable and give roles to service accounts, and manage their API keys.',
  'project:create': 'Create projects.',
  'agent:read': 'Read agents, their versions and skills.',
  'agent:write': 'Create agents and skills and write their draft versions.',
  'agent:publish': 'Publish, deprecate and archive agent versions and skills.',
  'council:read': 'Read councils and their versions.',
  'council:write': 'Create councils and write their draft versions.',
  'council:publish': 'Publish and archive council versions.',
  'org:task-template:manage': 'Manage organization-wide task templates.',
  'org:policy:write':
    'Write, check and publish organization and agent policy sets.',
  'org:evaluator:write': 'Write, publish and archive evaluators.',
  'org:secret:write': 'Set organization-wide secrets, such as model keys.',
  'org:knowledge:write': 'Write organization-wide project knowledge.',
  'org:work:read': 'Read work outside any project.',
  'org:work:write': 'Create, change, assign and move work outside any project.',
  'org:knowledge:read': 'Read the organization’s governed knowledge.',
  'org:knowledge:draft': 'Draft and submit versions of governed knowledge.',
  'org:knowledge:review':
    'Decide reviews of governed knowledge (its approvers).',
  'org:knowledge:publish': 'Publish and archive governed knowledge.',
  'org:knowledge:govern':
    'Manage governed knowledge’s stewards, scopes and metadata.',
  'org:audit:read': 'Read the organization’s audit log.',
  'org:insights:read':
    'Read how the organization’s agents are doing across its projects.',
  'org:template:read': 'Read the organization’s templates and starter kits.',
  'org:template:write':
    'Create templates and starter kits and write their draft versions.',
  'org:template:publish':
    'Publish and deprecate versions of templates and starter kits.',
  'org:meeting:read':
    'Read the organization’s own meetings, outside any project.',
  'org:meeting:write':
    'Schedule, change, start and end the organization’s own meetings.',
  'org:meeting:settings':
    'Change the organization’s meeting settings: what may be kept, guests, the bot’s name.',
  'project:read': 'Read the project.',
  'project:manage': 'Change and archive the project.',
  'project-member:manage': 'Give, change and remove roles in the project.',
  'automation:read': 'Read the project’s automations and workflows.',
  'automation:manage':
    'Create, change and archive automations and workflows, and publish workflow versions.',
  'policy:write': 'Write, check and publish the project’s policy sets.',
  'secret:write': 'Set the project’s secrets.',
  'task-template:manage': 'Manage the project’s task templates.',
  'task:read': 'Read tasks, their activity and artifacts.',
  'task:create': 'Create and retry tasks, and start evaluations.',
  'task:cancel': 'Cancel tasks.',
  'task:approve':
    'Approve, reject or send back tasks’ results and workflow approvals.',
  'workspace:read': 'Read tasks’ sandboxes.',
  'workspace:manage': 'Manage tasks’ sandboxes.',
  'file:read': 'Read and download the project’s files.',
  'file:write': 'Upload and delete the project’s files.',
  'knowledge:read': 'Read and search the project’s knowledge.',
  'knowledge:write': 'Write knowledge items and upload documents.',
  'knowledge:propose': 'Propose knowledge for someone to accept.',
  'knowledge:approve': 'Accept or reject proposed knowledge.',
  'model:invoke': 'Call models and embeddings through Pylon (tasks’ tokens).',
  'repository:token':
    'Get a short-lived token for a linked repository (tasks’ tokens only).',
  'session:use': 'Start and use sessions with agents and councils.',
  'agent:invoke':
    'Call the project’s agents over AG-UI with an API key (service accounts).',
  'work:read': 'Read the project’s work items.',
  'work:write': 'Create, change, assign and move the project’s work items.',
  'meeting:read': 'Read the project’s meetings.',
  'meeting:manage':
    'Schedule, change, start and end the project’s meetings and their participants.',
};
