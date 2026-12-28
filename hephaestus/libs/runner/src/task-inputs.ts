import { posix } from 'node:path';

import type { ApiTypes } from '@hephaestus/core';
import type {
  PinnedKnowledge,
  TaskResponse,
  TasksService,
} from '@hephaestus/tasks';

import type { AgentInputFile, ArtifactSink } from './agent-runtime.js';
import type { CurationTools, SkillCuration } from './skill-curation.js';
import { FileStore, FileStoreError } from './file-store.js';
import { RunnerFailure } from './runner.errors.js';
import { fileNameOf } from './sandbox-files.js';
import type { Checkout } from './repository-checkouts.js';
import type { Sandbox } from './sandbox-provisioner.js';
import type { TaskScaffolds } from './task-scaffolds.js';

/** Where a task's input files are in its sandbox. */
export const INPUTS_DIRECTORY = '/workspace/inputs';

/**
 * Names for files in one directory: each file's own, made safe, with `-2`,
 * `-3`… before the extension when two would collide.
 */
export function inputNames(fileNames: string[]): string[] {
  const taken = new Set<string>();
  return fileNames.map((name) => {
    const safe = fileNameOf(name);
    const extension = posix.extname(safe);
    const stem = safe.slice(0, safe.length - extension.length);
    let candidate = safe;
    for (let n = 2; taken.has(candidate); n++) {
      candidate = `${stem}-${n}${extension}`;
    }
    taken.add(candidate);
    return candidate;
  });
}

/**
 * The files a task starts from (docs/files.md), copied from Loculus (with
 * the task's token) into its sandbox's `/workspace/inputs` before the agent
 * runs, through `exec` (the sandbox has no network). A file that's gone,
 * not uploaded or too large fails the execution without retrying; Loculus
 * or the storage not answering is retried.
 */
export class TaskInputs {
  constructor(
    private readonly files: FileStore,
    private readonly maxBytes: number,
    private readonly tasks: Pick<
      TasksService,
      'pinnedContext' | 'briefForPrompt'
    >,
    private readonly scaffolds?: TaskScaffolds,
    private readonly curation?: SkillCuration,
  ) {}

  /** A curator's tools, for a version with `skill_curation` (`SkillCuration`). */
  curationFor(
    task: TaskResponse,
    capabilities: readonly string[] | undefined,
    executionId: string,
    sink: ArtifactSink,
  ): CurationTools | null {
    return this.curation?.forRun(task, capabilities, executionId, sink) ?? null;
  }

  /**
   * The task's scaffold, written into its sandbox before the agent runs
   * (`TaskScaffolds`); null without one.
   */
  async scaffold(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    checkout: Checkout | null,
  ): Promise<ApiTypes.ExecutionScaffold | null> {
    if (!task.scaffold) return null;
    if (!this.scaffolds) {
      throw new RunnerFailure(
        "The task has a scaffold and this runner can't write one",
        'infrastructure',
        false,
      );
    }
    return this.scaffolds.apply(task, token, sandbox, checkout);
  }

  /**
   * The task as the agent's prompt needs it: its brief as given, outside
   * text still named `{{name}}`, which `briefOf` marks as data.
   */
  async forPrompt(task: TaskResponse): Promise<TaskResponse> {
    if (task.untrustedInputs.length === 0) return task;
    // Tasks here are plain objects (the mapper's), whatever the DTO class says.
    return Object.assign(
      {},
      task,
      await this.tasks.briefForPrompt(task.organizationId, task.id),
    );
  }

  /** The knowledge pinned on the task, at the versions it got (docs/tasks.md, `context`). */
  context(task: TaskResponse): Promise<PinnedKnowledge[]> {
    if (task.context.length === 0) return Promise.resolve([]);
    return this.tasks.pinnedContext(task.organizationId, task.id);
  }

  async copyInto(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
  ): Promise<AgentInputFile[]> {
    if (task.inputFiles.length === 0) {
      return [];
    }
    if (!sandbox?.exec) {
      throw new RunnerFailure(
        "The task's input files go into its sandbox, and its agent version runs without one (runtime.sandboxRequired)",
        'infrastructure',
        false,
      );
    }
    const fetched = [];
    for (const { fileId } of task.inputFiles) {
      try {
        fetched.push(
          await this.files.fetch(task, token, fileId, this.maxBytes),
        );
      } catch (error) {
        if (error instanceof FileStoreError) {
          throw new RunnerFailure(
            `An input file can't be read: ${error.message}`,
            'infrastructure',
            error.retryable,
          );
        }
        throw error;
      }
    }
    const names = inputNames(fetched.map((file) => file.fileName));
    const copied: AgentInputFile[] = [];
    for (const [index, file] of fetched.entries()) {
      const path = `${INPUTS_DIRECTORY}/${names[index]}`;
      const result = await sandbox.exec(
        [
          'sh',
          '-c',
          'mkdir -p "$1" && cat > "$2"',
          'sh',
          INPUTS_DIRECTORY,
          path,
        ],
        { stdin: file.bytes, timeoutMs: 60_000 },
      );
      if (result.exitCode !== 0) {
        throw new RunnerFailure(
          `An input file couldn't be written into the sandbox: ${result.stderr.trim() || `exit code ${result.exitCode}`}`,
          'infrastructure',
        );
      }
      copied.push({
        path,
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.bytes.length,
      });
    }
    return copied;
  }
}
