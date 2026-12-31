import { isId, resourceFor } from './auth/credentials.js';
import type { Project } from './clients/polis/index.js';
import type { Run } from './commands/run.js';
import { requireOrganization } from './context.js';
import { NotFoundError } from './errors.js';
import { findMembership, memberships } from './organizations.js';

/** The context's organization and a token for it: projects are read and changed with the organization's token. */
export async function organizationToken(
  run: Run,
): Promise<{ organizationId: string; reference: string; token: string }> {
  const reference = requireOrganization(run.context);
  const organizationId = (await run.organizationId())!;
  const token = await run
    .credentials()
    .accessToken(resourceFor(organizationId));
  return { organizationId, reference, token };
}

/** How messages name the organization: its slug, found among the memberships when it was given by ID. */
export async function organizationName(
  run: Run,
  reference: string,
): Promise<string> {
  if (!isId(reference)) return reference;
  try {
    return (
      findMembership(await memberships(run), reference)?.organization.slug ??
      reference
    );
  } catch {
    return reference;
  }
}

/**
 * A project of the context's organization, by ID or slug. Polis has no lookup
 * by slug for projects, so a slug is found in the projects the person can
 * read (CLAUDE.md, Rules: IDs at the edges).
 */
export async function resolveProject(
  run: Run,
  reference: string,
  list?: Project[],
): Promise<Project> {
  const {
    organizationId,
    reference: organization,
    token,
  } = await organizationToken(run);
  const notFound = async () =>
    new NotFoundError(
      `There's no project "${reference}" in ${await organizationName(run, organization)} that you can read.`,
      'See `keramos project list`.',
    );
  if (!list && isId(reference)) {
    try {
      return await run.polis().project(token, organizationId, reference);
    } catch (error) {
      if (error instanceof NotFoundError) throw await notFound();
      throw error;
    }
  }
  const found = (
    list ?? (await run.polis().projects(token, organizationId))
  ).find((p) => p.id === reference || p.slug === reference);
  if (!found) throw await notFound();
  return found;
}
