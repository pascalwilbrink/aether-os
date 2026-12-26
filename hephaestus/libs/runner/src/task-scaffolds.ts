import { posix } from 'node:path';

import { unzipSync } from 'fflate';

import {
  ArcheionApi,
  createArcheionHttpClient,
  fetchFailure,
  type ApiTypes,
} from '@hephaestus/core';
import type { TaskResponse } from '@hephaestus/tasks';

import { FileStore, FileStoreError } from './file-store.js';
import { REPOSITORY_PATH, type Checkout } from './repository-checkouts.js';
import { RunnerFailure } from './runner.errors.js';
import type { Sandbox } from './sandbox-provisioner.js';

/** Where a scaffold goes without a repository and without a `path`. */
export const DEFAULT_SCAFFOLD_DIRECTORY = '/workspace/app';

/** A scaffold rendered into the task's project: its zip and each file's conflict mode. */
export interface RenderedScaffold {
  fileId: string;
  sha256: string;
  files: { path: string; conflicts: 'refuse' | 'skip' | 'replace' }[];
}

/**
 * Renders a task's scaffold (docs/archeion.md, Scaffolds on tasks):
 * Archeion's `POST …/renders?as=zip` with the **task's own token**, so the
 * zip is a file of the task's project in Loculus, kept with the task's
 * `file:write`. A refusal (parameters no longer valid, a version gone) is
 * `scaffold_failed`, never retried; the token refused is `access_denied`;
 * Archeion not answering is a retryable infrastructure failure.
 */
export abstract class ScaffoldRenderer {
  abstract render(
    task: TaskResponse,
    scaffold: ApiTypes.TaskScaffold,
    token: string,
  ): Promise<RenderedScaffold>;
}

/** No `ARCHEION_URL`: a task with a scaffold can't run (none can be created either). */
export class NoScaffoldRenderer extends ScaffoldRenderer {
  render(): Promise<RenderedScaffold> {
    return Promise.reject(
      new RunnerFailure(
        'The task has a scaffold and Hephaestus has no Archeion configured (ARCHEION_URL)',
        'infrastructure',
        false,
      ),
    );
  }
}

interface Problem {
  detail?: string;
  problems?: { path: string; message: string }[];
}

export class ArcheionScaffoldRenderer extends ScaffoldRenderer {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 60_000,
  ) {
    super();
  }

  async render(
    task: TaskResponse,
    scaffold: ApiTypes.TaskScaffold,
    token: string,
  ): Promise<RenderedScaffold> {
    const client = createArcheionHttpClient({
      baseUrl: this.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => token,
    });
    let result: { data?: unknown; error?: unknown; response?: Response };
    try {
      result = await ArcheionApi.renderVersion({
        client,
        path: { organizationId: task.organizationId },
        query: { as: 'zip' },
        body: {
          source: { versionId: scaffold.templateVersionId },
          parameters: scaffold.parameters,
          projectId: task.projectId,
        },
      });
    } catch (error) {
      throw new RunnerFailure(
        `Archeion didn't answer: ${fetchFailure(error)}`,
        'infrastructure',
      );
    }
    const status = result.response?.status ?? 0;
    const data = result.data as ArcheionApi.CompositionResponse | undefined;
    if (status === 200 && data?.archive) {
      return {
        fileId: data.archive.fileId,
        sha256: data.archive.sha256,
        files: data.files.map((file) => ({
          path: file.path,
          conflicts: file.conflicts,
        })),
      };
    }
    const problem = (result.error ?? {}) as Problem;
    const detail = problem.detail ?? `HTTP ${status}`;
    if (status === 401 || status === 403) {
      throw new RunnerFailure(
        `Archeion or Loculus refused the task's token for its scaffold: ${detail}`,
        'access_denied',
      );
    }
    if (status === 400 || status === 404 || status === 409) {
      throw new RunnerFailure(
        [
          `Archeion refused to render the scaffold ${scaffold.name}@${scaffold.version}: ${detail}`,
          ...(problem.problems ?? [])
            .slice(0, 10)
            .map((p) => `${p.path}: ${p.message}`),
        ].join('\n- '),
        'scaffold_failed',
      );
    }
    throw new RunnerFailure(
      `Archeion answered ${status}: ${detail}`,
      'infrastructure',
    );
  }
}

/** Where a task's scaffold is written in its sandbox. */
export function scaffoldDirectory(
  path: string | null,
  inRepository: boolean,
): string {
  if (inRepository) {
    return path ? posix.join(REPOSITORY_PATH, path) : REPOSITORY_PATH;
  }
  return path ? posix.join('/workspace', path) : DEFAULT_SCAFFOLD_DIRECTORY;
}

/** What happens to each file, given the paths that exist already. */
export function planWrites(
  files: RenderedScaffold['files'],
  existing: ReadonlySet<string>,
): { write: string[]; skip: string[]; replace: string[]; refused: string[] } {
  const plan = {
    write: [] as string[],
    skip: [] as string[],
    replace: [] as string[],
    refused: [] as string[],
  };
  for (const file of files) {
    if (!existing.has(file.path)) plan.write.push(file.path);
    else if (file.conflicts === 'skip') plan.skip.push(file.path);
    else if (file.conflicts === 'replace') plan.replace.push(file.path);
    else plan.refused.push(file.path);
  }
  return plan;
}

/** The scaffold's commit message; the sandbox's hook adds `Aether-Task`. */
export function scaffoldCommitMessage(scaffold: ApiTypes.TaskScaffold): string {
  return [
    `Scaffold ${scaffold.name}@${scaffold.version}`,
    '',
    `Files rendered by Archeion from ${scaffold.kind} ${scaffold.name}@${scaffold.version}, before the agent ran.`,
    '',
    `Aether-Scaffold: ${scaffold.templateVersionId}`,
  ].join('\n');
}

/**
 * A task's scaffold in its sandbox (docs/archeion.md, Scaffolds on tasks),
 * after the checkout and before the agent: rendered by Archeion into the
 * task's project (`ScaffoldRenderer`), read back from Loculus with the
 * task's token (its checksum checked), each file written under
 * `scaffoldDirectory` following its conflict mode (`refuse` fails the
 * execution `scaffold_failed`, naming the files, before anything is
 * written; `skip` leaves the file; `replace` overwrites it), and in a
 * repository committed as Aether-os (`Scaffold <name>@<version>`, with an
 * `Aether-Scaffold` trailer). A checkout that has that commit already (the
 * tree's branch, from an earlier execution) is left as it is.
 */
export class TaskScaffolds {
  constructor(
    private readonly renderer: ScaffoldRenderer,
    private readonly files: FileStore,
    private readonly maxBytes: number,
  ) {}

  async apply(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    checkout: Checkout | null,
  ): Promise<ApiTypes.ExecutionScaffold | null> {
    const scaffold = task.scaffold;
    if (!scaffold) return null;
    const exec = sandbox?.exec;
    if (!exec) {
      throw new RunnerFailure(
        "The task's scaffold is written into its sandbox, and its agent version runs without one (runtime.sandboxRequired)",
        'infrastructure',
        false,
      );
    }
    const directory = scaffoldDirectory(scaffold.path, checkout !== null);
    const run = async (
      command: string[],
      what: string,
      stdin?: Buffer,
    ): Promise<string> => {
      const result = await exec(command, { stdin, timeoutMs: 60_000 });
      if (result.exitCode !== 0) {
        throw new RunnerFailure(
          `The scaffold couldn't be written (${what}): ${result.stderr.trim() || `exit code ${result.exitCode}`}`,
          'infrastructure',
        );
      }
      return result.stdout.toString('utf8');
    };

    if (checkout) {
      const found = (
        await run(
          [
            'git',
            '-C',
            REPOSITORY_PATH,
            'log',
            '-n',
            '1',
            '--format=%H',
            '--fixed-strings',
            `--grep=Aether-Scaffold: ${scaffold.templateVersionId}`,
          ],
          'looking for its commit',
        )
      ).trim();
      if (found) {
        return {
          directory,
          fileId: null,
          sha256: null,
          written: [],
          skipped: [],
          replaced: [],
          commitSha: found,
          alreadyApplied: true,
        };
      }
    }

    const rendered = await this.renderer.render(task, scaffold, token);
    let bytes: Buffer;
    try {
      bytes = (
        await this.files.fetch(task, token, rendered.fileId, this.maxBytes)
      ).bytes;
    } catch (error) {
      if (error instanceof FileStoreError) {
        throw new RunnerFailure(
          `The scaffold's files can't be read: ${error.message}`,
          'infrastructure',
          error.retryable,
        );
      }
      throw error;
    }
    let contents: Record<string, Uint8Array>;
    try {
      contents = unzipSync(new Uint8Array(bytes));
    } catch (error) {
      throw new RunnerFailure(
        `The scaffold's zip can't be read: ${String(error)}`,
        'infrastructure',
        false,
      );
    }
    for (const file of rendered.files) {
      if (!safePath(file.path) || !contents[file.path]) {
        throw new RunnerFailure(
          `The scaffold's zip doesn't hold ${file.path} where it can be written`,
          'infrastructure',
          false,
        );
      }
    }

    const existing = new Set(
      (
        await run(
          [
            'sh',
            '-c',
            'cd "$1" 2>/dev/null || exit 0; shift; for p in "$@"; do if [ -e "$p" ] || [ -L "$p" ]; then printf "%s\\n" "$p"; fi; done',
            'sh',
            directory,
            ...rendered.files.map((file) => file.path),
          ],
          'checking what exists',
        )
      )
        .split('\n')
        .filter(Boolean),
    );
    const plan = planWrites(rendered.files, existing);
    if (plan.refused.length > 0) {
      throw new RunnerFailure(
        `The scaffold ${scaffold.name}@${scaffold.version} would overwrite files that exist (its conflict mode is refuse): ${plan.refused.slice(0, 20).join(', ')}${plan.refused.length > 20 ? ', …' : ''}`,
        'scaffold_failed',
      );
    }
    for (const path of [...plan.write, ...plan.replace]) {
      const target = posix.join(directory, path);
      await run(
        [
          'sh',
          '-c',
          'mkdir -p "$(dirname "$1")" && rm -f "$1" && cat > "$1"',
          'sh',
          target,
        ],
        `writing ${path}`,
        Buffer.from(contents[path]),
      );
    }

    let commitSha: string | null = null;
    const changed = [...plan.write, ...plan.replace];
    if (checkout && changed.length > 0) {
      const relative = changed.map((path) =>
        posix.relative(REPOSITORY_PATH, posix.join(directory, path)),
      );
      // The repository's .gitignore applies: an ignored file stays uncommitted.
      const ignored = new Set(
        (
          await exec(
            ['git', '-C', REPOSITORY_PATH, 'check-ignore', '--', ...relative],
            { timeoutMs: 60_000 },
          )
        ).stdout
          .toString('utf8')
          .split('\n')
          .filter(Boolean),
      );
      const tracked = relative.filter((path) => !ignored.has(path));
      if (tracked.length > 0) {
        await run(
          ['git', '-C', REPOSITORY_PATH, 'add', '--', ...tracked],
          'adding its files',
        );
      }
      const staged = await exec(
        ['git', '-C', REPOSITORY_PATH, 'diff', '--cached', '--quiet'],
        { timeoutMs: 60_000 },
      );
      if (staged.exitCode === 0) {
        // Nothing to commit (every file ignored, or the same as before).
        return {
          directory,
          fileId: rendered.fileId,
          sha256: rendered.sha256,
          written: plan.write,
          skipped: plan.skip,
          replaced: plan.replace,
          commitSha: null,
          alreadyApplied: false,
        };
      }
      await run(
        [
          'git',
          '-C',
          REPOSITORY_PATH,
          'commit',
          '--quiet',
          '--no-verify',
          '-F',
          '-',
        ],
        'committing it',
        Buffer.from(
          `${scaffoldCommitMessage(scaffold)}\nAether-Task: ${task.id}\n`,
        ),
      );
      commitSha = (
        await run(
          ['git', '-C', REPOSITORY_PATH, 'rev-parse', 'HEAD'],
          'its commit',
        )
      ).trim();
    }
    return {
      directory,
      fileId: rendered.fileId,
      sha256: rendered.sha256,
      written: plan.write,
      skipped: plan.skip,
      replaced: plan.replace,
      commitSha,
      alreadyApplied: false,
    };
  }
}

/** A relative path that stays where it's written. */
function safePath(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    !path
      .split('/')
      .some((part) => part === '..' || part === '' || part === '.')
  );
}
