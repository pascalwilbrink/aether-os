import { posix } from 'node:path';

import {
  InputArtifactUnavailableError,
  type ArtifactsService,
  type InputArtifact,
} from '@hephaestus/artifacts';
import type { ApiTypes } from '@hephaestus/core';
import type {
  PinnedKnowledge,
  TaskResponse,
  TasksService,
} from '@hephaestus/tasks';

import type {
  AgentInputArtifact,
  AgentInputFile,
  AgentLinkedFile,
  ArtifactSink,
} from './agent-runtime.js';
import type { CurationTools, SkillCuration } from './skill-curation.js';
import { FileStore, FileStoreError } from './file-store.js';
import { RunnerFailure } from './runner.errors.js';
import { fileNameOf } from './sandbox-files.js';
import type { Checkout } from './repository-checkouts.js';
import type { Sandbox } from './sandbox-provisioner.js';
import type { TaskScaffolds } from './task-scaffolds.js';
import type {
  KeepOutcome,
  KeptWorkspace,
  WorkspaceSnapshots,
} from './workspace-snapshots.js';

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
    private readonly artifacts?: Pick<ArtifactsService, 'inputsFor'>,
    private readonly workspaces?: WorkspaceSnapshots,
  ) {}

  /**
   * Keeps the sandbox's workspace across a long wait (`WorkspaceSnapshots`);
   * never throws.
   */
  keepWorkspace(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    executionId: string,
  ): Promise<KeepOutcome> {
    if (!this.workspaces) {
      return Promise.resolve({ kept: null, notKept: null });
    }
    return this.workspaces.keep(task, token, sandbox, executionId);
  }

  /** Unpacks a workspace an earlier execution kept into the sandbox. */
  async restoreWorkspace(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox,
    kept: KeptWorkspace,
  ): Promise<void> {
    await this.workspaces?.restore(task, token, sandbox, kept);
  }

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

  /**
   * What the task starts from, before its agent runs: its input files and
   * input artifacts' files in `/workspace/inputs` (named apart), and its
   * input artifacts (docs/tasks.md, Inputs from dependencies) resolved,
   * their text for the prompt. An input artifact it can't use fails the
   * execution without retrying. With `links` (a routine, which has no
   * sandbox: docs/routines.md, Inputs) nothing is copied: the files are
   * described (available, within the size limit) as `linkedFiles`, for
   * the routine to download.
   */
  async prepare(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    { links = false }: { links?: boolean } = {},
  ): Promise<{
    inputFiles: AgentInputFile[];
    inputArtifacts: AgentInputArtifact[];
    linkedFiles: AgentLinkedFile[];
  }> {
    const resolved = await this.resolveArtifacts(task);
    const artifactFiles = resolved.filter((artifact) => artifact.file);
    if (links) {
      const linkedFiles: AgentLinkedFile[] = [];
      for (const [fileId, artifactId] of [
        ...task.inputFiles.map(({ fileId }) => [fileId, null] as const),
        ...artifactFiles.map(
          (artifact) => [artifact.file!.fileId, artifact.artifactId] as const,
        ),
      ]) {
        try {
          const file = await this.files.describe(
            task,
            token,
            fileId,
            this.maxBytes,
          );
          linkedFiles.push({ ...file, artifactId });
        } catch (error) {
          throw inputFileFailure(error);
        }
      }
      return {
        inputFiles: [],
        inputArtifacts: resolved.map((artifact) =>
          agentInputOf(artifact, null),
        ),
        linkedFiles,
      };
    }
    const copied = await this.copy(
      task,
      token,
      sandbox,
      [
        ...task.inputFiles.map(({ fileId }) => fileId),
        ...artifactFiles.map((artifact) => artifact.file!.fileId),
      ],
      artifactFiles.length > 0 && task.inputFiles.length === 0
        ? "The task's input artifacts include files, which go into its sandbox, and its agent version runs without one (runtime.sandboxRequired)"
        : undefined,
    );
    const inputFiles = copied.slice(0, task.inputFiles.length);
    const filePaths = new Map(
      artifactFiles.map((artifact, index) => [
        artifact.artifactId,
        copied[task.inputFiles.length + index]!.path,
      ]),
    );
    return {
      inputFiles,
      inputArtifacts: resolved.map((artifact) =>
        agentInputOf(artifact, filePaths.get(artifact.artifactId) ?? null),
      ),
      linkedFiles: [],
    };
  }

  private async resolveArtifacts(task: TaskResponse): Promise<InputArtifact[]> {
    if ((task.inputArtifacts ?? []).length === 0) return [];
    if (!this.artifacts) {
      throw new RunnerFailure(
        "The task has input artifacts and this runner can't read them",
        'infrastructure',
        false,
      );
    }
    try {
      return await this.artifacts.inputsFor(task);
    } catch (error) {
      if (error instanceof InputArtifactUnavailableError) {
        throw new RunnerFailure(error.message, 'infrastructure', false);
      }
      throw error;
    }
  }

  /** The given files of the task's project, copied into `/workspace/inputs`. */
  async copyInto(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
  ): Promise<AgentInputFile[]> {
    return this.copy(
      task,
      token,
      sandbox,
      task.inputFiles.map(({ fileId }) => fileId),
    );
  }

  private async copy(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    fileIds: string[],
    noSandbox = "The task's input files go into its sandbox, and its agent version runs without one (runtime.sandboxRequired)",
  ): Promise<AgentInputFile[]> {
    if (fileIds.length === 0) {
      return [];
    }
    if (!sandbox?.exec) {
      throw new RunnerFailure(noSandbox, 'infrastructure', false);
    }
    const fetched = [];
    for (const fileId of fileIds) {
      try {
        fetched.push(
          await this.files.fetch(task, token, fileId, this.maxBytes),
        );
      } catch (error) {
        throw inputFileFailure(error);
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

function agentInputOf(
  artifact: InputArtifact,
  path: string | null,
): AgentInputArtifact {
  return {
    artifactId: artifact.artifactId,
    taskId: artifact.taskId,
    kind: artifact.kind,
    title: artifact.title,
    deliverableKey: artifact.deliverableKey,
    text: artifact.text,
    truncated: artifact.truncated,
    path,
    fileName: artifact.file?.fileName ?? null,
    pullRequest: artifact.pullRequest,
  };
}

/** A file that can't be read: gone, pending or too large, or Loculus down. */
function inputFileFailure(error: unknown): unknown {
  return error instanceof FileStoreError
    ? new RunnerFailure(
        `An input file can't be read: ${error.message}`,
        'infrastructure',
        error.retryable,
      )
    : error;
}
