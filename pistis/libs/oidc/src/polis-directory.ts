export type OrganizationRole = 'owner' | 'admin' | 'member' | 'viewer';
export type ProjectRole = 'approver' | 'editor' | 'viewer';
/** A user (the default) or a service account. */
export type SubjectType = 'user' | 'service_account';

/**
 * What Pistis asks Polis when issuing organization tokens: a user's roles in
 * an organization and its projects, and whether the organization is active. An interface, so
 * tests use a fake.
 */
export abstract class PolisDirectory {
  /** The user's roles in the organization, or null if they're not a member. */
  abstract membershipRoles(
    userId: string,
    organizationId: string,
    subjectType?: SubjectType,
  ): Promise<OrganizationRole[] | null>;

  /** The user's explicit project roles in the organization, by project ID. */
  abstract projectRoles(
    userId: string,
    organizationId: string,
    subjectType?: SubjectType,
  ): Promise<Record<string, ProjectRole>>;

  /**
   * A page of the organization's user members (their `sub`s), newest
   * membership first, with Polis's cursor for the next page.
   */
  abstract userMembers(
    organizationId: string,
    page: { limit: number; cursor?: string },
  ): Promise<{ subjects: string[]; nextCursor: string | null }>;

  /**
   * The organizations where the user is the only owner (`docs/deletion.md`:
   * their account can't be erased while they are), with their names.
   */
  abstract soleOwnerships(
    userId: string,
  ): Promise<{ organizationId: string; name: string }[]>;

  /**
   * The organization's status, or null if it doesn't exist: `deleting` while
   * its deletion can still be cancelled (only its owners get tokens then),
   * a deleted one as `suspended`.
   */
  abstract organizationStatus(
    organizationId: string,
  ): Promise<OrganizationStatus | null>;

  /**
   * Whose sign-ins to the organization need a second factor (its
   * `requireMfa` setting, `docs/mfa.md`); `none` when it doesn't exist.
   */
  abstract mfaRequirement(organizationId: string): Promise<MfaRequirement>;
}

/** An organization's `requireMfa`: nobody, owners and admins, or everyone. */
export type MfaRequirement = 'none' | 'admins' | 'everyone';

/** Whether an organization's requirement covers a member with these roles. */
export function mfaRequiredFor(
  requirement: MfaRequirement,
  roles: readonly string[],
): boolean {
  return (
    requirement === 'everyone' ||
    (requirement === 'admins' &&
      (roles.includes('owner') || roles.includes('admin')))
  );
}

export type OrganizationStatus = 'active' | 'suspended' | 'deleting';

/**
 * Whether a user with these roles gets a token for an organization in this
 * status: an active one, or one being deleted for its owners, who may still
 * cancel it (docs/deletion.md). Every service refuses writes there anyway.
 */
export function issuesUserTokens(
  status: OrganizationStatus | null,
  roles: readonly string[],
): boolean {
  return (
    status === 'active' || (status === 'deleting' && roles.includes('owner'))
  );
}
