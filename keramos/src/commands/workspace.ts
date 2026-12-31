import { Command } from 'commander';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { organizationResource } from '../auth/pistis.js';
import { WORKSPACE_FILE } from '../config/files.js';
import { NotFoundError, NotSignedInError, UsageError } from '../errors.js';
import { resolveOrganization } from '../organizations.js';
import { action, type Deps, type Run } from './run.js';

interface Checked {
  organization: string | undefined;
  project: string | undefined;
  /** Whether Polis confirmed each, by slug. */
  organizationChecked: boolean;
  projectChecked: boolean;
}

/**
 * The organization and project as Polis knows them, by slug, when the person
 * is signed in (CLAUDE.md, Local workspace); as given, and said so, when not.
 */
async function check(
  run: Run,
  organization: string | undefined,
  project: string | undefined,
): Promise<Checked> {
  const unchecked = {
    organization,
    project,
    organizationChecked: false,
    projectChecked: false,
  };
  if (!organization) return unchecked;
  const credentials = run.credentials();
  const signIn = await credentials.signIn();
  if (
    !credentials.usesApiKey &&
    !Object.keys(signIn?.refreshTokens ?? {}).length
  ) {
    run.output.note(
      'Not signed in, so the organization and project are written unchecked.',
    );
    return unchecked;
  }
  let membership;
  try {
    membership = await resolveOrganization(run, organization);
  } catch (error) {
    if (!(error instanceof NotSignedInError)) throw error;
    run.output.note(
      `${error.message} The organization and project are written unchecked.`,
    );
    return unchecked;
  }
  const checked = {
    ...unchecked,
    organization: membership.organization.slug,
    organizationChecked: true,
  };
  if (!project) return checked;

  const resource = organizationResource(membership.organizationId);
  if (!(await credentials.holds(resource))) {
    run.output.note(
      `Not signed in to ${membership.organization.slug}, so the project is written unchecked: \`keramos organization use ${membership.organization.slug}\` signs in.`,
    );
    return checked;
  }
  const found = (
    await run
      .polis()
      .projects(
        await credentials.accessToken(resource),
        membership.organizationId,
      )
  ).find((p) => p.id === project || p.slug === project);
  if (!found) {
    throw new NotFoundError(
      `There's no project "${project}" in ${membership.organization.slug} that you can read.`,
      'Check the name, or ask an admin of the organization for access.',
    );
  }
  if (found.status === 'archived')
    run.output.note(`The project ${found.slug} is archived.`);
  return { ...checked, project: found.slug, projectChecked: true };
}

/** `keramos.yaml`, commented for the people who'll edit it. */
function contents({ organization, project }: Checked): string {
  return [
    '# keramos.yaml: written by `keramos workspace init`, then edited.',
    '# The organization and project in Polis this workspace belongs to, by slug',
    '# or ID. Committed with the workspace: never a credential (keramos/CLAUDE.md).',
    organization ? `organization: ${organization}` : '# organization: acme',
    project ? `project: ${project}` : '# project: platform-team',
    '',
  ].join('\n');
}

async function init(run: Run, directory?: string): Promise<void> {
  const { deps, context, output } = run;
  const target = resolve(deps.cwd, directory ?? '.');
  if (existsSync(target) && !statSync(target).isDirectory())
    throw new UsageError(`${target} isn't a directory.`);
  const path = join(target, WORKSPACE_FILE);
  if (existsSync(path)) {
    throw new UsageError(
      `${path} exists already.`,
      'Change it with `keramos config set --local`, or edit it.',
    );
  }

  // A workspace above this one would otherwise lend it its own values.
  const fromAbove = (source: string | undefined) => source === 'workspace';
  const organization = fromAbove(context.organization.source)
    ? undefined
    : context.organization.value;
  const project = fromAbove(context.project.source)
    ? undefined
    : context.project.value;
  if (project && !organization) {
    throw new UsageError(
      `The project "${project}" needs its organization.`,
      'Pass `--organization` too.',
    );
  }
  if (context.workspacePath && dirname(context.workspacePath) !== target) {
    output.note(
      `This is inside the workspace at ${context.workspacePath}; the new one comes first here.`,
    );
  }

  const checked = await check(run, organization, project);
  mkdirSync(target, { recursive: true });
  writeFileSync(path, contents(checked), { flag: 'wx' });

  const shown = relative(deps.cwd, path) || WORKSPACE_FILE;
  output.result(
    {
      path,
      organization: checked.organization ?? null,
      project: checked.project ?? null,
      checked: {
        organization: checked.organizationChecked,
        project: checked.projectChecked,
      },
    },
    () =>
      [
        `Wrote ${shown.startsWith('..') ? path : shown}.`,
        checked.organization
          ? `Organization: ${checked.organization}${checked.organizationChecked ? '' : ' (unchecked)'}`
          : 'No organization yet: `keramos config set --local organization <slug>`.',
        ...(checked.organization
          ? [
              checked.project
                ? `Project:      ${checked.project}${checked.projectChecked ? '' : ' (unchecked)'}`
                : 'No project yet: `keramos config set --local project <slug>`.',
            ]
          : []),
      ].join('\n'),
  );
}

/** The local workspace (CLAUDE.md, Local workspace). */
export function workspaceCommand(deps: Deps): Command {
  const workspace = new Command('workspace').description(
    'A local workspace: keramos.yaml in a directory',
  );

  workspace
    .command('init')
    .description(
      'Make keramos.yaml in a directory, for the organization and project in effect (local; checks them in Polis when signed in)',
    )
    .argument('[directory]', 'where (made if needed); here by default')
    .addHelpText(
      'after',
      "\nWrites only keramos.yaml: the directories a workspace holds come with the commands that read them.\nThe organization and project come from --organization and --project, else KERAMOS_ORGANIZATION and\nKERAMOS_PROJECT, else the profile; signed in, they're checked in Polis and written as slugs.\n\nExamples:\n  keramos workspace init\n  keramos --organization acme --project platform-team workspace init agents-repo",
    )
    .action(action(deps, init));

  return workspace;
}
