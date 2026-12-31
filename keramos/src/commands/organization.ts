import { Command } from 'commander';
import { claimsOf } from '../auth/credentials.js';
import { organizationResource } from '../auth/pistis.js';
import { signInWithBrowser } from '../auth/sign-in.js';
import type { Membership, Organization } from '../clients/polis/index.js';
import { readGlobalConfig, writeGlobalConfig } from '../config/files.js';
import { requireOrganization } from '../context.js';
import { NotFoundError, NotSignedInError, UsageError } from '../errors.js';
import {
  findMembership,
  memberships,
  resolveOrganization,
} from '../organizations.js';
import { table } from '../output.js';
import { action, type Deps, type Run } from './run.js';

const roles = (membership: Membership) => membership.roles.join(', ');

async function list(run: Run): Promise<void> {
  const { output, context } = run;
  const items = await memberships(run);
  const current = context.organization.value;
  output.result({ items, nextCursor: null }, () =>
    items.length
      ? table(
          ['', 'SLUG', 'NAME', 'ROLES', 'ID'],
          items.map((m) => [
            current === m.organizationId || current === m.organization.slug
              ? '*'
              : '',
            m.organization.slug,
            m.organization.name,
            roles(m),
            m.organizationId,
          ]),
        )
      : "You're not a member of any organization. Create one with `keramos organization create <name>`.",
  );
}

/** The organization itself, read with a token for it when Keramos holds one. */
async function read(
  run: Run,
  membership: Membership,
): Promise<Organization | undefined> {
  const credentials = run.credentials();
  const resource = organizationResource(membership.organizationId);
  if (!(await credentials.holds(resource))) return undefined;
  try {
    return await run
      .polis()
      .organization(
        await credentials.accessToken(resource),
        membership.organizationId,
      );
  } catch (error) {
    // A sign-in that has ended leaves what the memberships say.
    if (error instanceof NotSignedInError) return undefined;
    throw error;
  }
}

async function show(run: Run, reference?: string): Promise<void> {
  const { output } = run;
  const membership = await resolveOrganization(
    run,
    reference ?? requireOrganization(run.context),
  );
  const organization = await read(run, membership);
  const data = organization
    ? { ...organization, roles: membership.roles }
    : {
        id: membership.organizationId,
        name: membership.organization.name,
        slug: membership.organization.slug,
        roles: membership.roles,
      };
  if (!organization) {
    output.note(
      `Not signed in to it, so only your membership is shown: \`keramos organization use ${membership.organization.slug}\` signs in.`,
    );
  }
  output.result(data, () =>
    [
      `${data.name} (${data.slug})`,
      `ID:      ${data.id}`,
      ...(organization
        ? [
            `Status:  ${organization.status}${organization.deleteAfter ? `, deleted after ${organization.deleteAfter}` : ''}`,
            `Created: ${organization.createdAt}`,
          ]
        : []),
      `Roles:   ${roles(membership)}`,
    ].join('\n'),
  );
}

/** Makes sure a token for the organization can be had: refreshing a kept sign-in, else signing in in the browser. */
async function signInTo(run: Run, membership: Membership): Promise<void> {
  const credentials = run.credentials();
  const resource = organizationResource(membership.organizationId);
  if (credentials.usesApiKey) {
    const claims = claimsOf(await credentials.accessToken(resource));
    if (claims.organizationId !== membership.organizationId) {
      throw new UsageError(
        `KERAMOS_API_KEY's service account acts in ${claims.organizationId ?? 'no organization'}, not ${membership.organization.slug}.`,
      );
    }
    return;
  }
  if (await credentials.holds(resource)) {
    try {
      await credentials.accessToken(resource);
      return;
    } catch (error) {
      if (!(error instanceof NotSignedInError)) throw error;
      run.output.note('That sign-in has ended: signing in again.');
    }
  }
  await run.deps.tokenStore.check();
  await signInWithBrowser(run, resource);
}

/** Writes the organization into the current profile (the project with it goes: it was another organization's). */
function remember(run: Run, membership: Membership): void {
  const { context, output } = run;
  const global = readGlobalConfig(context.globalConfigPath);
  const name = context.profileName.value;
  const profile = { ...global.profiles?.[name] };
  const previous = profile.organization;
  profile.organization = membership.organizationId;
  const changed =
    previous !== membership.organizationId &&
    previous !== membership.organization.slug;
  if (changed && profile.project) {
    delete profile.project;
    output.note(`Unset the profile's project: it was in another organization.`);
  }
  writeGlobalConfig(context.globalConfigPath, {
    ...global,
    profiles: { ...global.profiles, [name]: profile },
  });
  const { source, value } = context.organization;
  if (
    (source === 'env' || source === 'workspace') &&
    value !== membership.organizationId &&
    value !== membership.organization.slug
  ) {
    output.note(
      `${source === 'env' ? 'KERAMOS_ORGANIZATION' : `keramos.yaml (${context.workspacePath})`} still chooses "${value}" here: it comes before the profile.`,
    );
  }
}

async function use(run: Run, reference?: string): Promise<void> {
  const { output, context } = run;
  const items = await memberships(run);
  let membership: Membership | undefined;
  if (reference) {
    membership = await resolveOrganization(run, reference, items);
  } else if (items.length === 1) {
    membership = items[0];
  } else if (!items.length) {
    throw new NotFoundError(
      "You're not a member of any organization.",
      'Create one with `keramos organization create <name>`.',
    );
  } else {
    throw new UsageError(
      `You're a member of ${items.length} organizations: name one.`,
      `For example \`keramos organization use ${items[0]!.organization.slug}\`; \`keramos organization list\` shows them all.`,
    );
  }
  await signInTo(run, membership!);
  remember(run, membership!);
  const m = membership!;
  output.result(
    {
      profile: context.profileName.value,
      organizationId: m.organizationId,
      name: m.organization.name,
      slug: m.organization.slug,
      roles: m.roles,
    },
    () =>
      `Using ${m.organization.name} (${m.organization.slug}) in profile ${context.profileName.value}, as ${roles(m)}.`,
  );
}

/** A slug from a name: lowercase letters, digits and single hyphens (Polis's `Slug`). */
export function slugFrom(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '');
}

async function create(run: Run, name: string): Promise<void> {
  const { output, options } = run;
  const slug = typeof options.slug === 'string' ? options.slug : slugFrom(name);
  if (slug.length < 3) {
    throw new UsageError(
      `"${name}" makes no slug of 3 characters or more.`,
      'Pass `--slug`.',
    );
  }
  const credentials = run.credentials();
  const organization = await run
    .polis()
    .createOrganization(await credentials.anyAccessToken(), {
      name: name.trim(),
      slug,
    });
  if (options.use) {
    try {
      const membership = findMembership(
        await memberships(run),
        organization.id,
      ) ?? {
        // Polis made the caller its owner; its list may not show it yet.
        id: '',
        organizationId: organization.id,
        organization: { name: organization.name, slug: organization.slug },
        roles: ['owner'],
        subjectType: 'user',
        subject: '',
        version: 0,
        createdBy: '',
        createdAt: '',
        updatedAt: '',
      };
      await signInTo(run, membership);
      remember(run, membership);
    } catch (error) {
      // The organization exists either way: say so before the error.
      output.note(
        `Created ${organization.name} (${organization.slug}), but couldn't use it yet: \`keramos organization use ${organization.slug}\` tries again.`,
      );
      throw error;
    }
  }
  output.result(organization, () =>
    [
      `Created ${organization.name} (${organization.slug}), ${organization.id}. You're its owner.`,
      options.use
        ? `Using it in profile ${run.context.profileName.value}.`
        : `Run \`keramos organization use ${organization.slug}\` to work in it.`,
    ].join('\n'),
  );
}

/** Organizations in Polis (CLAUDE.md, Command structure). */
export function organizationCommand(deps: Deps): Command {
  const organization = new Command('organization').description(
    'Your organizations (Polis)',
  );

  organization
    .command('list')
    .description(
      "The organizations you're a member of, with your roles; * marks the current one (remote)",
    )
    .action(action(deps, list));

  organization
    .command('show')
    .description(
      'An organization, by slug or ID; the current one by default (remote)',
    )
    .argument('[organization]', 'slug or ID')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos organization show\n  keramos organization show acme',
    )
    .action(action(deps, show));

  organization
    .command('use')
    .description(
      'Work in an organization: signs in to it if needed and sets it in the profile (remote: resolves it, may open the browser)',
    )
    .argument('[organization]', 'slug or ID; with one membership, that one')
    .option(
      '--no-browser',
      'print the address to open instead of opening a browser',
    )
    .addHelpText(
      'after',
      `\nA token is for one organization, so the first \`use\` of one signs in to it in the browser;\nlater ones refresh the kept sign-in.\n\nExamples:\n  keramos organization use acme\n  keramos --profile staging organization use 0193c0de-0000-7000-8000-000000000001`,
    )
    .action(action(deps, use));

  organization
    .command('create')
    .description('Create an organization, with you as its owner (remote)')
    .argument('<name>', "the organization's name")
    .option(
      '--slug <slug>',
      'its slug: lowercase letters, digits and hyphens (from the name by default)',
    )
    .option('--use', 'then sign in to it and use it, as `organization use`')
    .option(
      '--no-browser',
      'with --use: print the address to open instead of opening a browser',
    )
    .addHelpText(
      'after',
      '\nExamples:\n  keramos organization create "Acme Corp"\n  keramos organization create "Acme Corp" --slug acme --use',
    )
    .action(action(deps, create));

  return organization;
}
