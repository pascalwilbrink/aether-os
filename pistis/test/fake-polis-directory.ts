import type {
  MfaRequirement,
  OrganizationRole,
  PolisDirectory,
  ProjectRole,
} from '@pistis/oidc';

/** Polis as Pistis sees it, set up by each test. */
export class FakePolisDirectory implements PolisDirectory {
  private readonly organizations = new Map<
    string,
    'active' | 'suspended' | 'deleting'
  >();
  private readonly memberships = new Map<string, OrganizationRole[]>();
  private readonly grants = new Map<string, Record<string, ProjectRole>>();
  private readonly mfa = new Map<string, MfaRequirement>();

  /** The organization's `requireMfa`. */
  requireMfa(organizationId: string, requirement: MfaRequirement): this {
    this.mfa.set(organizationId, requirement);
    return this;
  }

  mfaRequirement(organizationId: string): Promise<MfaRequirement> {
    return Promise.resolve(this.mfa.get(organizationId) ?? 'none');
  }

  addOrganization(
    id: string,
    status: 'active' | 'suspended' | 'deleting' = 'active',
  ): this {
    this.organizations.set(id, status);
    return this;
  }

  addMember(
    userId: string,
    organizationId: string,
    roles: OrganizationRole[],
  ): this {
    this.memberships.set(`${userId}/${organizationId}`, roles);
    return this;
  }

  grantProject(
    userId: string,
    organizationId: string,
    projectId: string,
    role: ProjectRole,
  ): this {
    const key = `${userId}/${organizationId}`;
    this.grants.set(key, { ...this.grants.get(key), [projectId]: role });
    return this;
  }

  projectRoles(
    userId: string,
    organizationId: string,
    _subjectType?: string,
  ): Promise<Record<string, ProjectRole>> {
    return Promise.resolve(
      this.grants.get(`${userId}/${organizationId}`) ?? {},
    );
  }

  removeMember(userId: string, organizationId: string): this {
    this.memberships.delete(`${userId}/${organizationId}`);
    return this;
  }

  membershipRoles(
    userId: string,
    organizationId: string,
    _subjectType?: string,
  ): Promise<OrganizationRole[] | null> {
    return Promise.resolve(
      this.memberships.get(`${userId}/${organizationId}`) ?? null,
    );
  }

  /** Newest first, in one page (no cursor). */
  userMembers(
    organizationId: string,
    page: { limit: number },
  ): Promise<{ subjects: string[]; nextCursor: string | null }> {
    const subjects = [...this.memberships.keys()]
      .filter((key) => key.endsWith(`/${organizationId}`))
      .map((key) => key.slice(0, -organizationId.length - 1))
      .reverse()
      .slice(0, page.limit);
    return Promise.resolve({ subjects, nextCursor: null });
  }

  /** Organizations where the user is the only owner (named by their ID). */
  soleOwnerships(
    userId: string,
  ): Promise<{ organizationId: string; name: string }[]> {
    const sole: { organizationId: string; name: string }[] = [];
    for (const [key, roles] of this.memberships) {
      const [subject, organizationId] = key.split('/');
      if (subject !== userId || !roles.includes('owner')) continue;
      const others = [...this.memberships].some(
        ([other, otherRoles]) =>
          other.endsWith(`/${organizationId}`) &&
          !other.startsWith(`${userId}/`) &&
          otherRoles.includes('owner'),
      );
      if (!others) sole.push({ organizationId, name: organizationId });
    }
    return Promise.resolve(sole);
  }

  organizationStatus(
    organizationId: string,
  ): Promise<'active' | 'suspended' | 'deleting' | null> {
    return Promise.resolve(this.organizations.get(organizationId) ?? null);
  }
}
