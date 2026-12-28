import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { OutcomesService } from './outcomes.service.js';

export const OUTCOME_RETENTION = Symbol('OUTCOME_RETENTION');

export interface OutcomeRetention {
  retentionMs: number;
  /** 0: never (tests call `prune`). */
  pruneIntervalMs: number;
}

const BATCH = 1000;

/**
 * Deletes outcomes past their retention (`OUTCOME_RETENTION_DAYS` since
 * they finished or last changed) every `OUTCOME_PRUNE_INTERVAL_MS`, a batch
 * at a time; instances share the work.
 */
@Injectable()
export class OutcomePruner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutcomePruner.name);
  private timer: NodeJS.Timeout | undefined;
  private pruning: Promise<unknown> | undefined;

  constructor(
    private readonly outcomes: OutcomesService,
    @Inject(OUTCOME_RETENTION) private readonly options: OutcomeRetention,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.pruneIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.pruning ??= this.prune()
        .then((deleted) => {
          if (deleted > 0) {
            this.logger.log(`Deleted ${deleted} outcomes past retention`);
          }
        })
        .catch((error: unknown) =>
          this.logger.warn(
            `Pruning outcomes failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.pruning = undefined;
        });
    }, this.options.pruneIntervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.pruning;
  }

  /** Deletes every outcome older than the retention; how many. */
  async prune(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.options.retentionMs);
    let deleted = 0;
    for (;;) {
      const batch = await this.outcomes.deleteBefore(before, BATCH);
      deleted += batch;
      if (batch < BATCH) return deleted;
    }
  }
}
