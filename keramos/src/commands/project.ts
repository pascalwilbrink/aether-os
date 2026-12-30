import { Command } from 'commander';
import type { Project } from '../clients/polis/index.js';
import { readGlobalConfig, writeGlobalConfig } from '../config/files.js';
import { requireProject } from '../context.js';
import { UsageError } from '../errors.js';
import {
  organizationName,
  organizationToken,
  resolveProject,
} from '../projects.js';
import { table } from '../output.js';
import { slugFrom } from './organization.js';
import { action, type Deps, type Run } from './run.js';

const isCurrent = (run: Run, project: Project) =>
  run.context.project.value === project.id ||
  run.context.project.value === project.slug;

async function list(run: Run): Promise<void> {
  const { output, options } = run;
  const { organizationId, reference, token } = await organizationToken(run);
  const all = await run.polis().projects(token, organizationId);
  const items = options.archived
    ? all
    : all.filter((p) => p.status !== 'archived');
  const hidden = all.length - items.length;
  const name = items.length
    ? reference
    : await organizationName(run, reference);
  output.result({ items, nextCursor: null }, () =>
    [
      items.length
        ? table(
            ['', 'SLUG', 'NAME', 'STATUS', 'ID'],
            items.map((p) => [
              isCurrent(run, p) ? '*' : '',
              p.slug,
              p.name,
              p.status,
              p.id,
            ]),
          ).replace(/\n$/, '')
        : `There are no projects in ${name} that you can read. Create one with \`keramos project create <name>\`.`,
      ...(hidden
        ? [`${hidden} archived not shown: \`--archived\` shows them.`]
        : []),
    ].join('\n'),
  );
}

async function show(run: Run, reference?: string): Promise<void> {
  const project = await resolveProject(
    run,
    reference ?? requireProject(run.context),
  );
  run.output.result(project, () =>
    [
      `${project.name} (${project.slug})`,
      `ID:          ${project.id}`,
      `Status:      ${project.status}`,
      ...(project.description ? [`Description: ${project.description}`] : []),
      ...(project.departmentId ? [`Department:  ${project.departmentId}`] : []),
      `Created:     ${project.createdAt}`,
    ].join('\n'),
  );
}

/**
 * Writes the project's ID into the current profile, with its organization's
 * when the profile names another (a project means nothing without it).
 */
function remember(run: Run, project: Project): void {
  const { context, output } = run;
  const global = readGlobalConfig(context.globalConfigPath);
  const name = context.profileName.value;
  const profile = { ...global.profiles?.[name] };
  if (profile.organization !== project.organizationId) {
    const before = profile.organization;
    profile.organization = project.organizationId;
    if (before)
      output.note(
        `Also set the profile's organization to the project's (${project.organizationId}).`,
      );
  }
  profile.project = project.id;
  writeGlobalConfig(context.globalConfigPath, {
    ...global,
    profiles: { ...global.profiles, [name]: profile },
  });
  const { source, value } = context.project;
  if (
    (source === 'env' || source === 'workspace') &&
    value !== project.id &&
    value !== project.slug
  ) {
    output.note(
      `${source === 'env' ? 'KERAMOS_PROJECT' : `keramos.yaml (${context.workspacePath})`} still chooses "${value}" here: it comes before the profile.`,
    );
  }
}

async function use(run: Run, reference: string): Promise<void> {
  const { output, context } = run;
  const project = await resolveProject(run, reference);
  if (project.status === 'archived')
    output.note(`${project.slug} is archived: it can be read, not changed.`);
  remember(run, project);
  output.result(
    {
      profile: context.profileName.value,
      organizationId: project.organizationId,
      projectId: project.id,
      name: project.name,
      slug: project.slug,
    },
    () =>
      `Using the project ${project.name} (${project.slug}) in profile ${context.profileName.value}.`,
  );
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
  const { organizationId, reference, token } = await organizationToken(run);
  const organization = await organizationName(run, reference);
  const project = await run.polis().createProject(token, organizationId, {
    name: name.trim(),
    slug,
    description:
      typeof options.description === 'string' ? options.description : '',
  });
  if (options.use) remember(run, project);
  output.result(project, () =>
    [
      `Created the project ${project.name} (${project.slug}) in ${organization}, ${project.id}.`,
      options.use
        ? `Using it in profile ${run.context.profileName.value}.`
        : `Run \`keramos project use ${project.slug}\` to work in it.`,
    ].join('\n'),
  );
}

async function archive(run: Run, reference: string): Promise<void> {
  const { output } = run;
  const { organizationId, token } = await organizationToken(run);
  const project = await resolveProject(run, reference);
  if (project.status === 'archived') {
    output.result(project, () => `${project.slug} was archived already.`);
    return;
  }
  const archived = await run
    .polis()
    .archiveProject(token, organizationId, project.id, project.version);
  output.result(archived, () =>
    [
      `Archived the project ${archived.name} (${archived.slug}).`,
      ...(isCurrent(run, archived)
        ? [
            "It's the current project: it can still be read, not changed. `keramos project use` another.",
          ]
        : []),
    ].join('\n'),
  );
}

/** Projects in Polis: a local workspace's remote side (CLAUDE.md, open question 1). */
export function projectCommand(deps: Deps): Command {
  const project = new Command('project').description(
    "Projects in Polis: a local workspace's remote side",
  );

  project
    .command('list')
    .description(
      "The organization's projects you can read; * marks the current one (remote)",
    )
    .option('--archived', 'archived projects too')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos project list\n  keramos --organization acme project list --archived',
    )
    .action(action(deps, list));

  project
    .command('show')
    .description(
      'A project, by slug or ID; the current one by default (remote)',
    )
    .argument('[project]', 'slug or ID')
    .action(action(deps, show));

  project
    .command('use')
    .description(
      'Work in a project: sets it (and its organization) in the profile (remote: resolves it)',
    )
    .argument('<project>', 'slug or ID, in the current organization')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos project use platform-team\n  keramos --organization acme project use platform-team',
    )
    .action(action(deps, use));

  project
    .command('create')
    .description(
      'Create a project in the current organization; Polis gives you a role in it (remote)',
    )
    .argument('<name>', "the project's name")
    .option(
      '--slug <slug>',
      'its slug, unique in the organization (from the name by default)',
    )
    .option('--description <text>', 'what it is for')
    .option('--use', 'then use it, as `project use`')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos project create "Platform team"\n  keramos project create "Platform team" --slug platform-team --description "Our agents" --use',
    )
    .action(action(deps, create));

  project
    .command('archive')
    .description(
      'Archive a project: it can still be read, not changed (remote)',
    )
    .argument(
      '<project>',
      'slug or ID; named every time, never the current one by default',
    )
    .addHelpText(
      'after',
      '\nExample:\n  keramos project archive old-experiments',
    )
    .action(action(deps, archive));

  return project;
}
