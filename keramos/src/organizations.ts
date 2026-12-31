import { claimsOf, organizationResourceOf } from './auth/credentials.js';
import type { Membership } from './clients/polis/index.js';
import { NotFoundError } from './errors.js';
import type { Run } from './commands/run.js';

/**
 * The organizations of whoever this run acts as (the person, or the API key's
 * service account), from Polis's memberships: how a slug becomes an ID, since
 * Polis's `by-slug` answers only with a token for that organization already.
 */
export async function memberships(run: Run): Promise<Membership[]> {
  const token = await run
    .credentials()
    .anyAccessToken(organizationResourceOf(run.context.organization.value));
  const claims = claimsOf(token);
  return run
    .polis()
    .memberships(
      token,
      claims.subType === 'service_account' ? 'service_account' : 'user',
      claims.sub,
    );
}

/** The membership of an organization given by ID or slug. */
export function findMembership(
  list: Membership[],
  reference: string,
): Membership | undefined {
  return list.find(
    (m) => m.organizationId === reference || m.organization.slug === reference,
  );
}

export async function resolveOrganization(
  run: Run,
  reference: string,
  list?: Membership[],
): Promise<Membership> {
  const found = findMembership(list ?? (await memberships(run)), reference);
  if (!found) {
    throw new NotFoundError(
      `You're not a member of an organization "${reference}".`,
      'See `keramos organization list`.',
    );
  }
  return found;
}
