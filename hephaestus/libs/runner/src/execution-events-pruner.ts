import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@hephaestus/core';

import { ExecutionEventsService } from './execution-events.service.js';

const DAY_MS = 24 * 60 * 60_000;

/**
 * Deletes executions' activity logs `EXECUTION_EVENTS_RETENTION_DAYS` after
 * the executions ended (0: never), every `EXECUTION_EVENTS_PRUNE_INTERVAL_MS`
 * (0: never; tests call `prune`). The executions, their artifacts and the
 * knowledge they used stay (docs/tasks.md, Activity).
 */
@Injectable()
export class ExecutionEventsPruner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ExecutionEventsPruner.name);
  private timer: NodeJS.Timeout | undefined;
  private pruning: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly events: ExecutionEventsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    const interval = this.config.get('EXECUTION_EVENTS_PRUNE_INTERVAL_MS', {
      infer: true,
    });
    if (interval > 0 && this.retentionDays > 0) {
      this.timer = setInterval(() => {
        this.pruning = this.prune().catch((error: unknown) =>
          this.logger.warn(`Deleting old activity failed: ${String(error)}`),
        );
      }, interval);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.pruning;
  }

  /** Deletes what's past its retention; how many events. */
  async prune(now = new Date()): Promise<number> {
    if (this.retentionDays === 0) return 0;
    const deleted = await this.events.prune(
      new Date(now.getTime() - this.retentionDays * DAY_MS),
    );
    if (deleted > 0) {
      this.logger.log(`Deleted ${deleted} activity events past retention`);
    }
    return deleted;
  }

  private get retentionDays(): number {
    return this.config.get('EXECUTION_EVENTS_RETENTION_DAYS', { infer: true });
  }
}
