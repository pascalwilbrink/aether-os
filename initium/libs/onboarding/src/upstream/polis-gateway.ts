/** Something Polis created, as Initium needs it. */
export interface Created {
  id: string;
  createdBy: string;
}

export interface CreatedPerson {
  id: string;
  /** The Pistis user it's linked to by email address, if one has signed up. */
  userId: string | null;
}

export type GroupKind = 'department' | 'team' | 'project';

/**
 * Polis, as Initium uses it: every call with the person's own token, so
 * Polis checks its own permissions. Refusals are `ProblemException`s with
 * Polis's status and code; Polis down is a `503`. An interface, so tests use
 * a fake.
 */
export abstract class PolisGateway {
  abstract createOrganization(
    token: string,
    body: { name: string; slug: string },
  ): Promise<Created>;

  /** An organization the person owns with this slug (from their memberships), if any. */
  abstract ownedOrganizationBySlug(
    token: string,
    sub: string,
    slug: string,
  ): Promise<string | null>;

  abstract createDepartment(
    token: string,
    organizationId: string,
    body: { name: string; slug: string; description: string },
  ): Promise<Created>;

  abstract createTeam(
    token: string,
    organizationId: string,
    body: {
      name: string;
      slug: string;
      description: string;
      departmentIds: string[];
    },
  ): Promise<Created>;

  abstract createProject(
    token: string,
    organizationId: string,
    body: {
      name: string;
      slug: string;
      description: string;
      departmentId: string | null;
    },
  ): Promise<Created>;

  /** The organization's department, team or project with this slug, if any. */
  abstract findBySlug(
    token: string,
    organizationId: string,
    kind: GroupKind,
    slug: string,
  ): Promise<Created | null>;

  abstract createPerson(
    token: string,
    organizationId: string,
    body: { name: string; email: string; departmentIds: string[] },
  ): Promise<CreatedPerson>;

  /** The organization's person with this (lowercase) email address, if any. */
  abstract findPersonByEmail(
    token: string,
    organizationId: string,
    email: string,
  ): Promise<CreatedPerson | null>;

  abstract createMembership(
    token: string,
    organizationId: string,
    body: { subject: string; roles: string[] },
  ): Promise<{ id: string }>;
}
