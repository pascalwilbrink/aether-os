import { createHash } from 'node:crypto';

import type { ApiTypes } from '@hephaestus/core';
import type { TaskResponse } from '@hephaestus/tasks';

import { FileStore, FileStoreError } from './file-store.js';
import { RunnerFailure } from './runner.errors.js';
import type { Sandbox } from './sandbox-provisioner.js';

/**
 * What isn't kept: the repository (on the task tree's branch), the input
 * files and the skills, which the next execution brings again.
 */
export const NOT_KEPT = ['repo', 'inputs', 'skills'] as const;

/**
 * Archives `/workspace` without what isn't kept, gzipped, to standard
 * output; exit 3 when there's nothing else. Plain POSIX `sh` and `tar -z`
 * (GNU's and BusyBox's), since sandbox images differ.
 */
export const ARCHIVE_SCRIPT = [
  'cd /workspace || exit 2',
  'set --',
  'for entry in .[!.]* ..?* *; do',
  '  [ -e "$entry" ] || [ -L "$entry" ] || continue',
  `  case "$entry" in ${NOT_KEPT.join('|')}) continue ;; esac`,
  '  set -- "$@" "./$entry"',
  'done',
  '[ "$#" -gt 0 ] || exit 3',
  'exec tar -czf - "$@"',
].join('\n');

/** Unpacks a kept workspace from standard input into `/workspace`. */
export const RESTORE_SCRIPT = 'cd /workspace && tar -xzf -';

export type KeptWorkspace = NonNullable<ApiTypes.ExecutionWorkspace['kept']>;

export type KeepOutcome =
  { kept: KeptWorkspace } | { kept: null; notKept: string | null };

/**
 * The sandbox's `/workspace` across long waits (docs/tasks.md, Sandboxes
 * across long waits): an execution that leaves its task waiting (for a
 * review, its subtasks or a budget) keeps it as a file of the task's
 * project in Loculus, with the task's token, before its sandbox goes; the
 * next execution unpacks it after the checkout and the scaffold. Both
 * sandbox drivers move it through `exec` (the sandbox has no network).
 */
export class WorkspaceSnapshots {
  constructor(
    private readonly files: FileStore,
    private readonly maxBytes: number,
  ) {}

  /**
   * Keeps the workspace; never throws. `notKept` says why not, or is null
   * when there was nothing to keep.
   */
  async keep(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox | null,
    executionId: string,
  ): Promise<KeepOutcome> {
    if (!sandbox?.exec) return { kept: null, notKept: null };
    if (this.maxBytes === 0) {
      return { kept: null, notKept: 'Keeping workspaces is turned off' };
    }
    if (!this.files.available) {
      return {
        kept: null,
        notKept: 'No file store to keep it in (LOCULUS_URL)',
      };
    }
    try {
      const archived = await sandbox.exec(['sh', '-c', ARCHIVE_SCRIPT], {
        timeoutMs: 300_000,
      });
      if (archived.exitCode === 3) return { kept: null, notKept: null };
      if (archived.exitCode !== 0) {
        return {
          kept: null,
          notKept: `The sandbox couldn't archive it (exit ${archived.exitCode}): ${archived.stderr.slice(-500).trim()}`,
        };
      }
      if (archived.stdout.length > this.maxBytes) {
        return {
          kept: null,
          notKept: `It's ${archived.stdout.length} bytes gzipped, more than the ${this.maxBytes} kept (WORKSPACE_SNAPSHOT_MAX_BYTES)`,
        };
      }
      const stored = await this.files.store(task, token, {
        fileName: `workspace-${executionId}.tar.gz`,
        contentType: 'application/gzip',
        bytes: archived.stdout,
      });
      return {
        kept: {
          fileId: stored.fileId,
          sha256: stored.sha256,
          sizeBytes: stored.sizeBytes,
          keptAt: new Date().toISOString(),
        },
      };
    } catch (error) {
      return {
        kept: null,
        notKept: `It couldn't be kept: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Unpacks a kept workspace into the sandbox. One gone fails the execution
   * without retrying (the wait outlived the file); Loculus not answering is
   * retried.
   */
  async restore(
    task: TaskResponse,
    token: string,
    sandbox: Sandbox,
    kept: KeptWorkspace,
  ): Promise<void> {
    if (!sandbox.exec) return;
    let bytes: Buffer;
    try {
      ({ bytes } = await this.files.fetch(
        task,
        token,
        kept.fileId,
        Math.max(this.maxBytes, kept.sizeBytes),
      ));
    } catch (error) {
      if (error instanceof FileStoreError) {
        throw new RunnerFailure(
          `The workspace kept for this task can't be read: ${error.message}`,
          'infrastructure',
          error.retryable,
        );
      }
      throw error;
    }
    if (createHash('sha256').update(bytes).digest('hex') !== kept.sha256) {
      throw new RunnerFailure(
        "The workspace kept for this task doesn't match its checksum",
        'infrastructure',
        false,
      );
    }
    const unpacked = await sandbox.exec(['sh', '-c', RESTORE_SCRIPT], {
      stdin: bytes,
      timeoutMs: 300_000,
    });
    if (unpacked.exitCode !== 0) {
      throw new RunnerFailure(
        `The kept workspace couldn't be unpacked (exit ${unpacked.exitCode}): ${unpacked.stderr.slice(-500).trim()}`,
        'infrastructure',
        false,
      );
    }
  }
}
