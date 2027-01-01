import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { TasksService } from '@hephaestus/tasks';

import { FileStore, FileStoreError } from './file-store.js';
import { RoutineRunsService } from './routine-runs.service.js';
import { RunnerFailure } from './runner.errors.js';
import { TaskTokens } from './task-tokens.js';

/** How long the task token behind one download lives. */
const DOWNLOAD_TOKEN_SECONDS = 300;

/**
 * A routine's run downloading one of its task's files (docs/routines.md,
 * Inputs): with the run's report token, while it's open, a file it was
 * given; Loculus's signed link, fresh, asked for with a short task token,
 * so links in the payload never expire before the routine uses them and
 * Hephaestus never passes the bytes on.
 */
@Injectable()
export class RoutineInputs {
  constructor(
    private readonly runs: RoutineRunsService,
    private readonly tasks: TasksService,
    private readonly tokens: TaskTokens,
    private readonly files: FileStore,
  ) {}

  async downloadUrl(
    routineRunId: string,
    reportToken: string | undefined,
    fileId: string,
  ): Promise<string> {
    const { taskId } = await this.runs.inputOf(
      routineRunId,
      reportToken,
      fileId,
    );
    const task = await this.tasks.get(taskId);
    try {
      const token = await this.tokens.issue({
        serviceAccountId: task.serviceAccountId,
        organizationId: task.organizationId,
        projectId: task.projectId,
        taskId: task.id,
        expiresInSeconds: DOWNLOAD_TOKEN_SECONDS,
      });
      return await this.files.downloadUrl(task, token, fileId);
    } catch (error) {
      if (
        (error instanceof FileStoreError && error.retryable) ||
        (error instanceof RunnerFailure && error.retryable)
      ) {
        throw new ServiceUnavailableException(error.message);
      }
      if (error instanceof FileStoreError || error instanceof RunnerFailure) {
        throw new NotFoundException(`File ${fileId} can't be downloaded now`);
      }
      throw error;
    }
  }
}
