export interface OrganizationState {
  id: string;
  status: 'active' | 'suspended';
  version: number;
}

export interface ProjectState {
  id: string;
  organizationId: string;
  status: 'active' | 'archived';
  version: number;
}

/** A department or team of an organization (Polis), for a resource's scopes. */
export interface GroupState {
  id: string;
  organizationId: string;
  status: 'active' | 'archived';
}

/** The departments and active teams a person of Polis is in. */
export interface PersonGroups {
  departmentIds: string[];
  teamIds: string[];
}

/**
 * Polis, as Episteme needs it: the current state of one organization or
 * project, or null if Polis doesn't know it. Throws `PolisUnavailableError`
 * when Polis can't be reached. An interface, so tests use a fake.
 */
export abstract class PolisClient {
  abstract getOrganization(
    organizationId: string,
  ): Promise<OrganizationState | null>;

  abstract getProject(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectState | null>;

  abstract getDepartment(
    organizationId: string,
    departmentId: string,
  ): Promise<GroupState | null>;

  abstract getTeam(
    organizationId: string,
    teamId: string,
  ): Promise<GroupState | null>;

  /** The person's departments and active teams, or null if Polis doesn't know them. */
  abstract getPersonGroups(
    organizationId: string,
    personId: string,
  ): Promise<PersonGroups | null>;
}
