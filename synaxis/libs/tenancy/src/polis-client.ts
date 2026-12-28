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

/** A person of an organization (Polis), for a meeting's participants. */
export interface PersonState {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  /** Their Pistis user's `sub`, once linked. */
  userId: string | null;
}

/** A department or team of an organization (Polis), for a meeting's owners. */
export interface GroupState {
  id: string;
  organizationId: string;
  status: 'active' | 'archived';
}

/**
 * Polis, as Synaxis needs it: the current state of one organization or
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

  abstract getPerson(
    organizationId: string,
    personId: string,
  ): Promise<PersonState | null>;

  abstract getTeam(
    organizationId: string,
    teamId: string,
  ): Promise<GroupState | null>;
}
