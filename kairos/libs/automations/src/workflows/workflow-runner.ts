import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { Transactional } from '@kairos/core';

import { WorkflowRunsService } from './workflow-runs.service.js';
import { WorkflowTaskCancellations } from './workflow-task-cancellations.js';

/** How long a cancellation waits for its task to be known. */
const HELD_FOR_MS = 24 * 60 * 60 * 1000;

export const WORKFLOW_RUNNER_OPTIONS = Symbol('WORKFLOW_RUNNER_OPTIONS');

export interface WorkflowRunnerOptions {
  /** How often due waits and approval timeouts are looked for; 0: never (tests call `tick`). */
  intervalMs: number;
}

/** Due runs handled in one round at most; the rest wait for the next. */
const BATCH = 100;

/**
 * Wakes workflow runs whose wait ended or whose approval timed out
 * (docs/workflows.md, Running): every `WORKFLOW_INTERVAL_MS`, each due run
 * in a transaction of its own, locked `SKIP LOCKED` so instances share the
 * work. One that fails is logged and tried again next round.
 */
@Injectable()
export class WorkflowRunner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(WorkflowRunner.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly runs: WorkflowRunsService,
    private readonly cancellations: WorkflowTaskCancellations,
    @Inject(WORKFLOW_RUNNER_OPTIONS)
    private readonly options: WorkflowRunnerOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs > 0) {
      this.timer = setInterval(() => {
        this.ticking ??= this.tick()
          .catch((error: unknown) =>
            this.logger.warn(
              `Waking workflow runs failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            this.ticking = undefined;
          });
      }, this.options.intervalMs);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.ticking;
  }

  /**
   * Wakes every run due at `now`, and forgets task cancellations held for
   * more than a day; how many runs woke.
   */
  async tick(now = new Date()): Promise<number> {
    await this.cancellations.prune(new Date(now.getTime() - HELD_FOR_MS));
    let woke = 0;
    for (const stepRunId of await this.runs.due(now, BATCH)) {
      try {
        if (await this.wake(stepRunId, now)) woke += 1;
      } catch (error) {
        this.logger.error(
          `Workflow step run ${stepRunId} failed to wake: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return woke;
  }

  @Transactional()
  private wake(stepRunId: string, now: Date): Promise<boolean> {
    return this.runs.wake(stepRunId, now);
  }
}
