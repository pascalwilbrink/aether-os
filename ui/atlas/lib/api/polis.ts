import "server-only";

import { config } from "../config";
import type { components } from "./generated/polis-api";
import { all, ApiError, call, type Page } from "./http";

/** Polis types, generated from contracts/polis.openapi.yaml (`pnpm generate:api`). */
export type PolisSchemas = components["schemas"];
export type Organization = PolisSchemas["OrganizationResponse"];
export type SubjectMembership = PolisSchemas["SubjectMembershipResponse"];
export type Department = PolisSchemas["DepartmentResponse"];
export type Team = PolisSchemas["TeamResponse"];
export type TeamMember = PolisSchemas["TeamMemberResponse"];
export type Project = PolisSchemas["ProjectResponse"];
export type Membership = PolisSchemas["MembershipResponse"];
export type OrganizationRole = PolisSchemas["OrganizationRole"];
export type ProjectMembership = PolisSchemas["ProjectMembershipResponse"];
export type ProjectRole = PolisSchemas["ProjectRole"];
export type SubjectType = PolisSchemas["SubjectType"];
export type Person = PolisSchemas["PersonResponse"];
export type PersonRequest = PolisSchemas["PersonRequest"];
export type Invitation = PolisSchemas["InvitationResponse"];
export type InvitationRequest = PolisSchemas["InvitationRequest"];
export type InvitationRole = PolisSchemas["InvitationRole"];
export type InvitationStatus = PolisSchemas["InvitationStatus"];
export type InvitationSummary = PolisSchemas["InvitationSummary"];
export type OrganizationSettings = PolisSchemas["OrganizationSettingsResponse"];
export type RequireMfa = PolisSchemas["SecuritySettings"]["requireMfa"];
export type OrganizationDeletion = PolisSchemas["OrganizationDeletionResponse"];

const json = (method: string, body?: unknown) => ({ method, body });
const query = (params: Record<string, string | null | undefined>) => {
  const search = new URLSearchParams({ limit: "100" });
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  return search.toString();
};

/** The signed-in person's organizations, with names and roles (any token of theirs). */
export const myMemberships = (token: string, sub: string) =>
  all((cursor) =>
    call<Page<SubjectMembership>>(
      config.polisUrl,
      `/v1/memberships?${query({ subjectType: "user", subject: sub, cursor })}`,
      token,
    ),
  );

export const getOrganization = (token: string, organizationId: string) =>
  call<Organization>(
    config.polisUrl,
    `/v1/organizations/${organizationId}`,
    token,
  );

// --- Deleting the organization (docs/deletion.md) ---

/**
 * Asks for the organization to be deleted (owners): `deleting` until
 * `deleteAfter`, when it's deleted for good. The slug confirms it.
 */
export const deleteOrganization = (
  token: string,
  organizationId: string,
  confirmSlug: string,
  version: number,
) =>
  call<Organization>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/delete`,
    token,
    {
      ...json("POST", { confirmSlug }),
      headers: { "if-match": `"${version}"` },
    },
  );

/** Keeps an organization that's being deleted (owners): `active` again. */
export const cancelOrganizationDeletion = (
  token: string,
  organizationId: string,
  version: number,
) =>
  call<Organization>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/cancel-deletion`,
    token,
    { method: "POST", headers: { "if-match": `"${version}"` } },
  );

/** How the organization's deletion stands, or null if it was never asked for. */
export async function getOrganizationDeletion(
  token: string,
  organizationId: string,
): Promise<OrganizationDeletion | null> {
  try {
    return await call<OrganizationDeletion>(
      config.polisUrl,
      `/v1/organizations/${organizationId}/deletion`,
      token,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

// --- Departments ---

const departments = (organizationId: string) =>
  `/v1/organizations/${organizationId}/departments`;

export const listDepartments = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Department>>(
      config.polisUrl,
      `${departments(organizationId)}?${query({ cursor })}`,
      token,
    ),
  );

export const getDepartment = (
  token: string,
  organizationId: string,
  departmentId: string,
) =>
  call<Department>(
    config.polisUrl,
    `${departments(organizationId)}/${departmentId}`,
    token,
  );

export const createDepartment = (
  token: string,
  organizationId: string,
  body: PolisSchemas["CreateDepartmentRequest"],
) =>
  call<Department>(
    config.polisUrl,
    departments(organizationId),
    token,
    json("POST", body),
  );

export const updateDepartment = (
  token: string,
  organizationId: string,
  departmentId: string,
  body: PolisSchemas["UpdateDepartmentRequest"],
) =>
  call<Department>(
    config.polisUrl,
    `${departments(organizationId)}/${departmentId}`,
    token,
    json("PUT", body),
  );

export const archiveDepartment = (
  token: string,
  organizationId: string,
  departmentId: string,
) =>
  call<Department>(
    config.polisUrl,
    `${departments(organizationId)}/${departmentId}/archive`,
    token,
    json("POST"),
  );

// --- Teams ---

const teams = (organizationId: string) =>
  `/v1/organizations/${organizationId}/teams`;

export const listTeams = (
  token: string,
  organizationId: string,
  filter: { departmentId?: string; personId?: string } = {},
) =>
  all((cursor) =>
    call<Page<Team>>(
      config.polisUrl,
      `${teams(organizationId)}?${query({ ...filter, cursor })}`,
      token,
    ),
  );

export const getTeam = (
  token: string,
  organizationId: string,
  teamId: string,
) => call<Team>(config.polisUrl, `${teams(organizationId)}/${teamId}`, token);

export const createTeam = (
  token: string,
  organizationId: string,
  body: PolisSchemas["CreateTeamRequest"],
) =>
  call<Team>(config.polisUrl, teams(organizationId), token, json("POST", body));

export const updateTeam = (
  token: string,
  organizationId: string,
  teamId: string,
  body: PolisSchemas["UpdateTeamRequest"],
) =>
  call<Team>(
    config.polisUrl,
    `${teams(organizationId)}/${teamId}`,
    token,
    json("PUT", body),
  );

export const archiveTeam = (
  token: string,
  organizationId: string,
  teamId: string,
) =>
  call<Team>(
    config.polisUrl,
    `${teams(organizationId)}/${teamId}/archive`,
    token,
    json("POST"),
  );

export const listTeamMembers = (
  token: string,
  organizationId: string,
  teamId: string,
) =>
  all((cursor) =>
    call<Page<TeamMember>>(
      config.polisUrl,
      `${teams(organizationId)}/${teamId}/members?${query({ cursor })}`,
      token,
    ),
  );

export const addTeamMember = (
  token: string,
  organizationId: string,
  teamId: string,
  personId: string,
) =>
  call<TeamMember>(
    config.polisUrl,
    `${teams(organizationId)}/${teamId}/members`,
    token,
    json("POST", { personId }),
  );

export const removeTeamMember = (
  token: string,
  organizationId: string,
  teamId: string,
  personId: string,
) =>
  call<void>(
    config.polisUrl,
    `${teams(organizationId)}/${teamId}/members/${personId}`,
    token,
    json("DELETE"),
  );

// --- Agent placements: where Agora's agents sit ---

export type AgentPlacement = PolisSchemas["AgentPlacementResponse"];
export type AgentPlacementRequest = PolisSchemas["UpdateAgentPlacementRequest"];

const agentPlacement = (organizationId: string, agentId: string) =>
  `/v1/organizations/${organizationId}/agent-placements/${agentId}`;

/** An agent's department, teams and responsibilities (empty when never placed). */
export const getAgentPlacement = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  call<AgentPlacement>(
    config.polisUrl,
    agentPlacement(organizationId, agentId),
    token,
  );

/** Replaces the whole placement, if it's still at `version`. */
export const updateAgentPlacement = (
  token: string,
  organizationId: string,
  agentId: string,
  version: number,
  body: AgentPlacementRequest,
) =>
  call<AgentPlacement>(
    config.polisUrl,
    agentPlacement(organizationId, agentId),
    token,
    { ...json("PUT", body), headers: { "if-match": `"${version}"` } },
  );

// --- Persons ---

const persons = (organizationId: string) =>
  `/v1/organizations/${organizationId}/persons`;

export const listPersons = (
  token: string,
  organizationId: string,
  filter: { departmentId?: string } = {},
) =>
  all((cursor) =>
    call<Page<Person>>(
      config.polisUrl,
      `${persons(organizationId)}?${query({ ...filter, cursor })}`,
      token,
    ),
  );

export const getPerson = (
  token: string,
  organizationId: string,
  personId: string,
) =>
  call<Person>(
    config.polisUrl,
    `${persons(organizationId)}/${personId}`,
    token,
  );

export const createPerson = (
  token: string,
  organizationId: string,
  body: PersonRequest,
) =>
  call<Person>(
    config.polisUrl,
    persons(organizationId),
    token,
    json("POST", body),
  );

export const updatePerson = (
  token: string,
  organizationId: string,
  personId: string,
  body: PersonRequest,
) =>
  call<Person>(
    config.polisUrl,
    `${persons(organizationId)}/${personId}`,
    token,
    json("PUT", body),
  );

export const deletePerson = (
  token: string,
  organizationId: string,
  personId: string,
) =>
  call<void>(
    config.polisUrl,
    `${persons(organizationId)}/${personId}`,
    token,
    json("DELETE"),
  );

// --- Invitations (`docs/invitations.md`) ---

const invitation = (organizationId: string, personId: string) =>
  `${persons(organizationId)}/${personId}/invitation`;

/** Invites someone with a role; Polis applies it at once when they've signed up with a verified address. */
export const invitePerson = (
  token: string,
  organizationId: string,
  personId: string,
  body: InvitationRequest,
) =>
  call<Invitation>(
    config.polisUrl,
    invitation(organizationId, personId),
    token,
    json("POST", body),
  );

/** Someone's current or last invitation (`404` when they never had one). */
export const getPersonInvitation = (
  token: string,
  organizationId: string,
  personId: string,
) =>
  call<Invitation>(
    config.polisUrl,
    invitation(organizationId, personId),
    token,
  );

/** Revokes someone's pending invitation, as read (`version`: `412` when it changed since). */
export const revokePersonInvitation = (
  token: string,
  organizationId: string,
  personId: string,
  version: number,
) =>
  call<Invitation>(
    config.polisUrl,
    `${invitation(organizationId, personId)}/revoke`,
    token,
    { method: "POST", headers: { "if-match": `"${version}"` } },
  );

/** The organization's settings (its invitations'), at the organization's `version`. */
export const getOrganizationSettings = (
  token: string,
  organizationId: string,
) =>
  call<OrganizationSettings>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/settings`,
    token,
  );

/**
 * Whether invitations wait for a verified email address (owners only;
 * `If-Match` the version read). Turning it off grants the pending
 * invitations of people who've signed up.
 */
export const setRequireVerifiedEmail = (
  token: string,
  organizationId: string,
  requireVerifiedEmail: boolean,
  version: number,
) =>
  call<OrganizationSettings>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/settings/invitations`,
    token,
    {
      method: "PUT",
      body: { requireVerifiedEmail },
      headers: { "if-match": `"${version}"` },
    },
  );

/**
 * Whose sign-ins to the organization need a second factor (`requireMfa`,
 * owners only; `If-Match` the version read). Pistis checks it on every
 * token it issues for the organization.
 */
export const setRequireMfa = (
  token: string,
  organizationId: string,
  requireMfa: RequireMfa,
  version: number,
) =>
  call<OrganizationSettings>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/settings/security`,
    token,
    {
      method: "PUT",
      body: { requireMfa },
      headers: { "if-match": `"${version}"` },
    },
  );

/** One page of the organization's invitations, newest first. */
export const listInvitations = (
  token: string,
  organizationId: string,
  filter: {
    status?: InvitationStatus;
    cursor?: string | null;
    limit?: number;
  } = {},
) => {
  const search = new URLSearchParams({ limit: String(filter.limit ?? 50) });
  if (filter.status) search.set("status", filter.status);
  if (filter.cursor) search.set("cursor", filter.cursor);
  return call<Page<Invitation>>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/invitations?${search}`,
    token,
  );
};

// --- Projects: created, placed in a department and archived here ---

/** The organization's projects in a department. */
export const listProjectsInDepartment = (
  token: string,
  organizationId: string,
  departmentId: string,
) =>
  all((cursor) =>
    call<Page<Project>>(
      config.polisUrl,
      `/v1/organizations/${organizationId}/projects?${query({ departmentId, cursor })}`,
      token,
    ),
  );

/** Every project of the organization (owners and admins read them all). */
export const listProjects = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Project>>(
      config.polisUrl,
      `/v1/organizations/${organizationId}/projects?${query({ cursor })}`,
      token,
    ),
  );

export const getProject = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  call<Project>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/projects/${projectId}`,
    token,
  );

/** A new project (`project:create`), in a department or none. */
export const createProject = (
  token: string,
  organizationId: string,
  body: PolisSchemas["CreateProjectRequest"],
) =>
  call<Project>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/projects`,
    token,
    json("POST", body),
  );

/**
 * Moves a project into a department or out of one (`null`; `project:manage`,
 * `If-Match` the version shown).
 */
export const setProjectDepartment = (
  token: string,
  organizationId: string,
  projectId: string,
  departmentId: string | null,
  version: number,
) =>
  call<Project>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/projects/${projectId}/department`,
    token,
    {
      method: "PUT",
      body: { departmentId },
      headers: { "if-match": `"${version}"` },
    },
  );

/**
 * Archives a project (`project:manage`, `If-Match` the version shown): it
 * takes no new work, and can't be undone.
 */
export const archiveProject = (
  token: string,
  organizationId: string,
  projectId: string,
  version: number,
) =>
  call<Project>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/projects/${projectId}/archive`,
    token,
    { method: "POST", headers: { "if-match": `"${version}"` } },
  );

/** Deletes an archived project for good (`docs/deletion.md`): `204`. */
export const deleteProject = (
  token: string,
  organizationId: string,
  projectId: string,
  version: number,
) =>
  call<void>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/projects/${projectId}`,
    token,
    { method: "DELETE", headers: { "if-match": `"${version}"` } },
  );

// --- Memberships: who may use the organization, with which roles ---

const memberships = (organizationId: string) =>
  `/v1/organizations/${organizationId}/memberships`;

export const listMemberships = (
  token: string,
  organizationId: string,
  subjectType?: SubjectType,
) =>
  all((cursor) =>
    call<Page<Membership>>(
      config.polisUrl,
      `${memberships(organizationId)}?${query({ subjectType, cursor })}`,
      token,
    ),
  );

export const createMembership = (
  token: string,
  organizationId: string,
  body: PolisSchemas["CreateMembershipRequest"],
) =>
  call<Membership>(
    config.polisUrl,
    memberships(organizationId),
    token,
    json("POST", body),
  );

export const updateMembership = (
  token: string,
  organizationId: string,
  membershipId: string,
  roles: OrganizationRole[],
) =>
  call<Membership>(
    config.polisUrl,
    `${memberships(organizationId)}/${membershipId}`,
    token,
    json("PUT", { roles }),
  );

export const deleteMembership = (
  token: string,
  organizationId: string,
  membershipId: string,
) =>
  call<void>(
    config.polisUrl,
    `${memberships(organizationId)}/${membershipId}`,
    token,
    json("DELETE"),
  );

// --- Project memberships: a member's one role in a project ---

const projectMemberships = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/memberships`;

export const listProjectMemberships = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  all((cursor) =>
    call<Page<ProjectMembership>>(
      config.polisUrl,
      `${projectMemberships(organizationId, projectId)}?${query({ cursor })}`,
      token,
    ),
  );

export const createProjectMembership = (
  token: string,
  organizationId: string,
  projectId: string,
  body: PolisSchemas["CreateProjectMembershipRequest"],
) =>
  call<ProjectMembership>(
    config.polisUrl,
    projectMemberships(organizationId, projectId),
    token,
    json("POST", body),
  );

export const updateProjectMembership = (
  token: string,
  organizationId: string,
  projectId: string,
  membershipId: string,
  role: ProjectRole,
) =>
  call<ProjectMembership>(
    config.polisUrl,
    `${projectMemberships(organizationId, projectId)}/${membershipId}`,
    token,
    json("PUT", { role }),
  );

export const deleteProjectMembership = (
  token: string,
  organizationId: string,
  projectId: string,
  membershipId: string,
) =>
  call<void>(
    config.polisUrl,
    `${projectMemberships(organizationId, projectId)}/${membershipId}`,
    token,
    json("DELETE"),
  );

// --- Roles ---

export type Roles = PolisSchemas["RolesResponse"];
export type PermissionDescription = PolisSchemas["PermissionDescription"];

/** The platform's fixed roles and what each may do (any token). */
export const listRoles = (token: string) =>
  call<Roles>(config.polisUrl, "/v1/roles", token);

export type OrganizationExport = PolisSchemas["OrganizationExportResponse"];
export type OrganizationExportDownload =
  PolisSchemas["OrganizationExportDownload"];

/** The organization's latest exports, newest first (`docs/export.md`; owners). */
export const listOrganizationExports = (
  token: string,
  organizationId: string,
) =>
  call<Page<OrganizationExport>>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/exports?limit=5`,
    token,
  );

/**
 * Asks for an export of the organization's data (owners, signed in within 5
 * minutes): the same `key` again is the same export, so a form sent twice
 * asks once.
 */
export const requestOrganizationExport = (
  token: string,
  organizationId: string,
  key: string,
) =>
  call<OrganizationExport>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/exports`,
    token,
    { method: "POST", headers: { "idempotency-key": key } },
  );

/** Signed URLs for a ready export's manifest and parts (a fresh sign-in). */
export const downloadOrganizationExport = (
  token: string,
  organizationId: string,
  exportId: string,
) =>
  call<OrganizationExportDownload>(
    config.polisUrl,
    `/v1/organizations/${organizationId}/exports/${exportId}/download`,
    token,
  );
