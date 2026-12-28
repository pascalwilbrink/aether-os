import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  createHephaestusHttpClient,
  fetchFailure,
  HephaestusApi,
  ServiceTokens,
} from '@kriterion/core';

/** Hephaestus couldn't be asked for tasks' briefs (503). */
export class TaskBriefsUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(
      `Kriterion: Hephaestus can't be reached right now (${reason}). Try again.`,
    );
  }
}

/** Tasks' briefs, to make suite cases from (Hephaestus's `…/brief`). */
export abstract class TaskBriefs {
  /** The task's brief, or null when the organization has no such task. */
  abstract brief(
    organizationId: string,
    taskId: string,
  ): Promise<HephaestusApi.TaskBriefResponse | null>;
}

/** Without `HEPHAESTUS_URL`: no briefs can be read. */
@Injectable()
export class NoTaskBriefs extends TaskBriefs {
  brief(): Promise<never> {
    return Promise.reject(
      new TaskBriefsUnavailableError('HEPHAESTUS_URL is not set'),
    );
  }
}

export const TASK_BRIEFS_OPTIONS = Symbol('TASK_BRIEFS_OPTIONS');

export interface TaskBriefsOptions {
  baseUrl: string;
  timeoutMs?: number;
}

/**
 * `TaskBriefs` from Hephaestus's `GET …/tasks/{taskId}/brief` with
 * Kriterion's own token (`platform:read`), the generated client. A refused
 * token is renewed once; a 404 is no task; anything else but a 2xx is
 * `TaskBriefsUnavailableError`.
 */
@Injectable()
export class HttpTaskBriefs extends TaskBriefs {
  private readonly logger = new Logger(HttpTaskBriefs.name);
  private readonly client: ReturnType<typeof createHephaestusHttpClient>;

  constructor(
    @Inject(TASK_BRIEFS_OPTIONS) options: TaskBriefsOptions,
    private readonly tokens: ServiceTokens,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createHephaestusHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async brief(
    organizationId: string,
    taskId: string,
  ): Promise<HephaestusApi.TaskBriefResponse | null> {
    let refreshed = false;
    for (;;) {
      let answer: Awaited<ReturnType<typeof HephaestusApi.getTaskBrief>>;
      try {
        answer = await HephaestusApi.getTaskBrief({
          client: this.client,
          path: { organizationId, taskId },
        });
      } catch (error) {
        throw this.unavailable(fetchFailure(error));
      }
      const { data, error, response } = answer;
      if (!response) throw this.unavailable(fetchFailure(error));
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      if (response.status === 404) return null;
      if (!response.ok || !data) {
        throw this.unavailable(`HTTP ${response.status}`);
      }
      return data;
    }
  }

  private unavailable(reason: string): TaskBriefsUnavailableError {
    this.logger.warn(`A task's brief couldn't be read: ${reason}`);
    return new TaskBriefsUnavailableError(reason);
  }
}
