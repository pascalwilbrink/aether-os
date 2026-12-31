import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command } from 'commander';
import { parse } from 'yaml';
import { z } from 'zod';
import { claimsOf, isId } from '../auth/credentials.js';
import type {
  Agent,
  AgentVersion,
  NewAgentVersion,
} from '../clients/agora/index.js';
import {
  zCreateAgentRequest,
  zCreateAgentVersionRequest,
} from '../clients/agora/generated/zod.gen.js';
import type { Execution, Task } from '../clients/hephaestus/index.js';
import { requireProject } from '../context.js';
import {
  CommandFailedError,
  KeramosError,
  NotFoundError,
  UsageError,
} from '../errors.js';
import { table } from '../output.js';
import {
  organizationName,
  organizationToken,
  resolveProject,
} from '../projects.js';
import { action, type Deps, type Run } from './run.js';

/**
 * An agent of the context's organization, by ID or name. Agora has no lookup
 * by name and names aren't unique, so a name is found in the organization's
 * agents: active ones first, and two with the name are a usage error naming
 * their IDs (CLAUDE.md, Rules: IDs at the edges).
 */
async function resolveAgent(
  run: Run,
  reference: string,
): Promise<{ agent: Agent; organizationId: string; token: string }> {
  const {
    organizationId,
    reference: organization,
    token,
  } = await organizationToken(run);
  const notFound = async () =>
    new NotFoundError(
      `There's no agent "${reference}" in ${await organizationName(run, organization)}.`,
      'See `keramos agent list`.',
    );
  if (isId(reference)) {
    try {
      const agent = await run.agora().agent(token, organizationId, reference);
      return { agent, organizationId, token };
    } catch (error) {
      if (error instanceof NotFoundError) throw await notFound();
      throw error;
    }
  }
  const named = (await run.agora().agents(token, organizationId)).filter(
    (a) => a.name === reference,
  );
  const active = named.filter((a) => a.status === 'active');
  const candidates = active.length ? active : named;
  if (!candidates.length) throw await notFound();
  if (candidates.length > 1)
    throw new UsageError(
      `${candidates.length} agents are named "${reference}".`,
      `Name one by its ID: ${candidates.map((a) => a.id).join(', ')}.`,
    );
  return { agent: candidates[0]!, organizationId, token };
}

/** A version by its number or ID among the agent's. */
function findVersion(
  versions: AgentVersion[],
  reference: string,
  agent: Agent,
): AgentVersion {
  const found = versions.find(
    (v) => v.id === reference || String(v.version) === reference,
  );
  if (!found)
    throw new NotFoundError(
      `${agent.name} has no version "${reference}".`,
      `See \`keramos agent show ${agent.id}\`.`,
    );
  return found;
}

const modelOf = (version: AgentVersion) =>
  `${version.model.provider}/${version.model.model}`;

async function list(run: Run): Promise<void> {
  const { output, options } = run;
  const { organizationId, reference, token } = await organizationToken(run);
  const all = await run.agora().agents(token, organizationId);
  const items = options.archived
    ? all
    : all.filter((a) => a.status !== 'archived');
  const hidden = all.length - items.length;
  const name = items.length
    ? reference
    : await organizationName(run, reference);
  output.result({ items, nextCursor: null }, () =>
    [
      items.length
        ? table(
            ['NAME', 'STATUS', 'PUBLISHED', 'ID'],
            items.map((a) => [
              a.name,
              a.status,
              a.latestVersionId ? 'yes' : 'no',
              a.id,
            ]),
          ).replace(/\n$/, '')
        : `There are no agents in ${name}. Create one with \`keramos agent create\`.`,
      ...(hidden
        ? [`${hidden} archived not shown: \`--archived\` shows them.`]
        : []),
    ].join('\n'),
  );
}

async function show(run: Run, reference: string): Promise<void> {
  const { agent, organizationId, token } = await resolveAgent(run, reference);
  const versions = await run.agora().versions(token, organizationId, agent.id);
  run.output.result({ ...agent, versions }, () =>
    [
      agent.name,
      `ID:          ${agent.id}`,
      `Status:      ${agent.status}`,
      ...(agent.description ? [`Description: ${agent.description}`] : []),
      `Published:   ${
        versions.find((v) => v.id === agent.latestVersionId)?.version ?? 'none'
      }`,
      `Created:     ${agent.createdAt}`,
      '',
      versions.length
        ? table(
            ['VERSION', 'STATUS', 'MODEL', 'CREATED', 'ID'],
            versions.map((v) => [
              String(v.version),
              v.status,
              modelOf(v),
              v.createdAt,
              v.id,
            ]),
          ).replace(/\n$/, '')
        : 'No versions yet.',
    ].join('\n'),
  );
}

/**
 * An agent file (CLAUDE.md, Local workspace): Agora's create request, with
 * its first version as Agora's version request under `version`, checked
 * with the Zod schemas generated from Agora's contract.
 */
const zAgentFile = zCreateAgentRequest
  .extend({ version: zCreateAgentVersionRequest.optional() })
  .strict();

function readAgentFile(
  run: Run,
  path: string,
): z.infer<typeof zAgentFile> & { path: string } {
  const full = resolve(run.deps.cwd, path);
  let raw: unknown;
  try {
    raw = parse(readFileSync(full, 'utf8'));
  } catch (error) {
    throw new UsageError(
      `Can't read ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const parsed = zAgentFile.safeParse(raw);
  if (!parsed.success)
    throw new UsageError(
      `${path} isn't an agent file:\n${parsed.error.issues
        .map((i) => `  ${i.path.join('.') || '(file)'}: ${i.message}`)
        .join('\n')}`,
      "It holds Agora's create request (`name`, `description`) and, under `version`, its first version (keramos/CLAUDE.md, Local workspace).",
    );
  return { ...parsed.data, path };
}

/** The same error, telling what was already made (a retry would make it again). */
function after(error: unknown, done: string): unknown {
  if (!(error instanceof KeramosError)) return error;
  const next = new KeramosError(
    error.message,
    error.exitCode,
    [done, error.hint].filter(Boolean).join(' '),
  );
  next.problem = error.problem;
  return next;
}

async function create(run: Run, name?: string): Promise<void> {
  const { output, options } = run;
  const file = options.file
    ? readAgentFile(run, options.file as string)
    : undefined;
  const request = {
    name: name ?? file?.name,
    description:
      (options.description as string | undefined) ?? file?.description ?? '',
  };
  if (!request.name)
    throw new UsageError(
      'No name for the agent.',
      'Give it as an argument, or in a file with `--file`.',
    );
  const version: NewAgentVersion | undefined = file?.version;
  if (options.publish && !version)
    throw new UsageError(
      '`--publish` needs a version to publish.',
      'Give one under `version` in the file of `--file`.',
    );

  const { organizationId, token } = await organizationToken(run);
  const agora = run.agora();
  const agent = await agora.createAgent(token, organizationId, {
    name: request.name,
    description: request.description,
  });
  let created: AgentVersion | undefined;
  if (version) {
    try {
      created = await agora.createVersion(
        token,
        organizationId,
        agent.id,
        version,
      );
      if (options.publish)
        created = await agora.publishVersion(
          token,
          organizationId,
          agent.id,
          created.id,
        );
    } catch (error) {
      throw after(
        error,
        created
          ? `The agent ${agent.id} and its version ${created.version} were created: publish it with \`keramos agent publish ${agent.id}\`.`
          : `The agent ${agent.id} was created without a version.`,
      );
    }
  }
  output.result({ ...agent, versions: created ? [created] : [] }, () =>
    [
      `Created the agent ${agent.name} (${agent.id}).`,
      ...(created
        ? [
            created.status === 'published'
              ? `Published its version ${created.version} (${modelOf(created)}).`
              : `Its version ${created.version} is a draft: \`keramos agent publish ${agent.id}\` publishes it.`,
          ]
        : []),
    ].join('\n'),
  );
}

async function publish(run: Run, reference: string): Promise<void> {
  const { agent, organizationId, token } = await resolveAgent(run, reference);
  const versions = await run.agora().versions(token, organizationId, agent.id);
  const chosen = run.options.agentVersion
    ? findVersion(versions, run.options.agentVersion as string, agent)
    : versions
        .filter((v) => v.status === 'draft')
        .sort((a, b) => b.version - a.version)[0];
  if (!chosen)
    throw new CommandFailedError(
      `${agent.name} has no draft version to publish.`,
      'Name one with `--agent-version`, or create one in Iris.',
    );
  const published = await run
    .agora()
    .publishVersion(token, organizationId, agent.id, chosen.id);
  run.output.result(published, () =>
    chosen.status === 'published'
      ? `Version ${published.version} of ${agent.name} was published already.`
      : `Published version ${published.version} of ${agent.name}: new tasks run it.`,
  );
}

async function deprecate(run: Run, reference: string): Promise<void> {
  const { agent, organizationId, token } = await resolveAgent(run, reference);
  let versionId = agent.latestVersionId;
  if (run.options.agentVersion) {
    const versions = await run
      .agora()
      .versions(token, organizationId, agent.id);
    versionId = findVersion(
      versions,
      run.options.agentVersion as string,
      agent,
    ).id;
  }
  if (!versionId)
    throw new CommandFailedError(
      `${agent.name} has no published version to deprecate.`,
      'Name one with `--agent-version`.',
    );
  const deprecated = await run
    .agora()
    .deprecateVersion(token, organizationId, agent.id, versionId);
  run.output.result(deprecated, () =>
    versionId === agent.latestVersionId
      ? `Deprecated version ${deprecated.version} of ${agent.name}: it has no published version now, so new tasks can't run it (tasks that pinned it go on).`
      : `Version ${deprecated.version} of ${agent.name} is deprecated.`,
  );
}

async function archive(run: Run, reference: string): Promise<void> {
  const { agent, organizationId, token } = await resolveAgent(run, reference);
  if (agent.status === 'archived') {
    run.output.result(agent, () => `${agent.name} was archived already.`);
    return;
  }
  const archived = await run
    .agora()
    .archiveAgent(token, organizationId, agent.id, agent.version);
  run.output.result(
    archived,
    () => `Archived ${agent.name}: it can be read, not changed or run.`,
  );
}

/**
 * The service account a task runs as (tasks never run as a person,
 * ../docs/identity.md): `--as`, by ID or name among the organization's, or
 * with `KERAMOS_API_KEY` its own service account.
 */
async function serviceAccount(
  run: Run,
  organizationId: string,
  token: string,
): Promise<string> {
  const reference = run.options.as as string | undefined;
  if (!reference) {
    const claims = claimsOf(token);
    if (claims.subType === 'service_account') return claims.sub;
  }
  const accounts = (
    await run.pistis().serviceAccounts(token, organizationId)
  ).filter((a) => a.status === 'active');
  if (!reference)
    throw new UsageError(
      'No service account to run the task as: tasks never run as a person.',
      accounts.length
        ? `Pass \`--as\` with one of: ${accounts.map((a) => a.name).join(', ')}.`
        : 'The organization has none: an owner or admin makes one in Atlas.',
    );
  const found = accounts.filter(
    (a) => a.id === reference || a.name === reference,
  );
  if (found.length > 1)
    throw new UsageError(
      `${found.length} service accounts are named "${reference}".`,
      `Name one by its ID: ${found.map((a) => a.id).join(', ')}.`,
    );
  if (!found.length)
    throw new NotFoundError(
      `There's no active service account "${reference}".`,
      accounts.length
        ? `The organization's: ${accounts.map((a) => a.name).join(', ')}.`
        : undefined,
    );
  return found[0]!.id;
}

const FINISHED = new Set(['succeeded', 'failed', 'cancelled']);
/** States a person has to act on: following them would wait for that person. */
const NEEDS_A_PERSON = new Set(['awaiting_review', 'paused']);

const clock = (at: string) => at.slice(11, 19);

/**
 * Follows a task's activity until it ends, or waits for a person: the
 * latest execution's events, a page at a time, from where it was left.
 * Hephaestus decides everything; Keramos only reads.
 */
async function follow(
  run: Run,
  ids: { organizationId: string; projectId: string; token: string },
  started: Task,
): Promise<Task> {
  const { organizationId, projectId, token } = ids;
  const hephaestus = run.hephaestus();
  const interval = run.deps.pollIntervalMs ?? 1000;
  const followed = new Map<string, number>();
  let task = started;
  let status = task.status;
  const drain = async (execution: Execution) => {
    if (!followed.has(execution.id)) {
      followed.set(execution.id, 0);
      run.output.line(
        `--- execution ${execution.number} (attempt ${execution.attempt})`,
      );
    }
    for (;;) {
      const page = await hephaestus.activity(
        token,
        organizationId,
        projectId,
        task.id,
        execution.id,
        followed.get(execution.id)!,
      );
      for (const event of page.items) {
        const level = event.level === 'info' ? '' : `${event.level}: `;
        const tool = event.toolName ? `${event.toolName}: ` : '';
        run.output.line(
          `${clock(event.createdAt)} ${level}${tool}${event.message}`,
        );
      }
      followed.set(execution.id, page.nextAfter);
      if (page.items.length < 100) return;
    }
  };
  // Every execution's events, oldest execution first (a retry comes after
  // the one it replaced), until it has ended and been read to the end.
  const ended = new Set<string>();
  const catchUp = async () => {
    const executions = await hephaestus.executions(
      token,
      organizationId,
      projectId,
      task.id,
    );
    for (const execution of [...executions].reverse()) {
      if (ended.has(execution.id)) continue;
      await drain(execution);
      if (execution.endedAt !== null) ended.add(execution.id);
    }
  };
  for (;;) {
    await catchUp();
    task = await hephaestus.task(token, organizationId, projectId, task.id);
    if (task.status !== status) {
      run.output.line(`--- task ${task.status}`);
      status = task.status;
    }
    if (FINISHED.has(task.status) || NEEDS_A_PERSON.has(task.status)) {
      // What an execution wrote between the last read and its end.
      await catchUp();
      return task;
    }
    await new Promise((done) => setTimeout(done, interval));
  }
}

async function runAgent(
  run: Run,
  reference: string,
  title: string,
): Promise<void> {
  const { output, options, context } = run;
  const project = await resolveProject(run, requireProject(context));
  const { agent, organizationId, token } = await resolveAgent(run, reference);
  let agentVersionId: string | undefined;
  if (options.agentVersion) {
    const versions = await run
      .agora()
      .versions(token, organizationId, agent.id);
    agentVersionId = findVersion(
      versions,
      options.agentVersion as string,
      agent,
    ).id;
  }
  const serviceAccountId = await serviceAccount(run, organizationId, token);
  const created = await run.hephaestus().createTask(
    token,
    organizationId,
    project.id,
    {
      title,
      ...(options.description
        ? { description: options.description as string }
        : {}),
      agentId: agent.id,
      ...(agentVersionId ? { agentVersionId } : {}),
      serviceAccountId,
    },
    // A new key per run (CLAUDE.md, Rules): the client doesn't retry.
    randomUUID(),
  );
  if (options.detach) {
    output.result(
      created,
      () =>
        `Created the task ${created.id} in ${project.slug}: ${agent.name} runs it (${created.status}).`,
    );
    return;
  }
  output.note(
    `Task ${created.id} in ${project.slug}: ${agent.name} runs it. Interrupting Keramos stops following it, not the task.`,
  );
  const task = await follow(
    run,
    { organizationId, projectId: project.id, token },
    created,
  );
  if (task.status === 'failed' || task.status === 'cancelled') {
    const error = new CommandFailedError(
      `The task ${task.id} ${task.status === 'failed' ? `failed (${task.failureReason ?? 'no reason given'})` : 'was cancelled'}.`,
      'Its page in Iris has the whole record.',
    );
    output.result(task, () => '');
    throw error;
  }
  output.result(task, () =>
    task.status === 'succeeded'
      ? `The task ${task.id} succeeded.${task.primaryArtifactId ? ` Its result is the artifact ${task.primaryArtifactId}.` : ''}`
      : task.status === 'awaiting_review'
        ? `The task ${task.id} waits for a review: approve or send back its drafts in Iris.`
        : `The task ${task.id} is paused${task.pausedFor ? ` (its ${task.pausedFor} budget ran out)` : ''}: it goes on when there's room again.`,
  );
}

export function agentCommand(deps: Deps): Command {
  const agent = new Command('agent').description(
    'Agents and their versions in Agora, run by Hephaestus',
  );

  agent
    .command('list')
    .description("The organization's agents (remote)")
    .option('--archived', 'archived agents too')
    .action(action(deps, list));

  agent
    .command('show')
    .description('An agent and its versions, by name or ID (remote)')
    .argument('<agent>', 'name or ID')
    .action(action(deps, show));

  agent
    .command('create')
    .description(
      'Create an agent, from flags or a file with its first version (remote)',
    )
    .argument('[name]', "the agent's name (the file's by default)")
    .option('--description <text>', 'what it is for')
    .option(
      '--file <path>',
      "an agent file: Agora's create request, and its first version under `version`",
    )
    .option('--publish', 'publish the version from the file')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos agent create "Bug fixer" --description "Fixes reported bugs"\n  keramos agent create --file agents/bug-fixer.yaml --publish',
    )
    .action(action(deps, create));

  agent
    .command('publish')
    .description(
      'Publish a version; the latest draft by default. The one published before is deprecated (remote)',
    )
    .argument('<agent>', 'name or ID')
    .option('--agent-version <number|id>', 'the version to publish')
    .action(action(deps, publish));

  agent
    .command('deprecate')
    .description(
      'Deprecate a version; the published one by default, leaving none published (remote)',
    )
    .argument('<agent>', 'name or ID')
    .option('--agent-version <number|id>', 'the version to deprecate')
    .action(action(deps, deprecate));

  agent
    .command('archive')
    .description(
      'Archive an agent: it can be read, not changed or run (remote)',
    )
    .argument('<agent>', 'name or ID; named every time')
    .action(action(deps, archive));

  agent
    .command('run')
    .description(
      'Run the agent on a task in the current project, and follow its activity until it ends (remote)',
    )
    .argument('<agent>', 'name or ID')
    .argument('<title>', "the task's title: what to do")
    .option('--description <text>', 'what and why, in more words')
    .option(
      '--as <service-account>',
      'the service account it runs as, by name or ID (with KERAMOS_API_KEY, its own)',
    )
    .option(
      '--agent-version <number|id>',
      'run this version, not the published one',
    )
    .option('--detach', "create the task and don't follow it")
    .addHelpText(
      'after',
      '\nExamples:\n  keramos agent run "Bug fixer" "Fix the login redirect" --as ci-bot\n  keramos agent run "Bug fixer" "Fix the login redirect" --as ci-bot --detach --output json',
    )
    .action(action(deps, runAgent));

  return agent;
}
