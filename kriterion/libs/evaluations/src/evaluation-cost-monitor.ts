import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { EvaluationCosts } from './evaluation-costs.js';
import { UsageUnavailableError } from './evaluation.errors.js';

export const COST_MONITOR_OPTIONS = Symbol('COST_MONITOR_OPTIONS');

export interface CostMonitorOptions {
  /** How often costs are checked; 0: never (tests call `tick`). */
  intervalMs: number;
}

/** Evaluations checked in one round at most; the rest wait for the next. */
const BATCH = 100;

/**
 * Every `EVALUATION_COST_INTERVAL_MS`, asks Pylon what each running
 * evaluation (and each that ended since its last check) has cost, records
 * it and cancels those that reached their `maxCostUsd` (`EvaluationCosts`).
 * An evaluation can overshoot its limit by what its tasks spend between two
 * checks. Pylon not answering is logged, and tried again next round. Every
 * instance checks; recording takes the evaluation's row lock, and checking
 * twice changes nothing.
 */
@Injectable()
export class EvaluationCostMonitor
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(EvaluationCostMonitor.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly costs: EvaluationCosts,
    @Inject(COST_MONITOR_OPTIONS)
    private readonly options: CostMonitorOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs > 0) {
      this.timer = setInterval(() => {
        this.ticking ??= this.tick().finally(() => {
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

  /** Checks every evaluation due; how many were checked. */
  async tick(): Promise<number> {
    let checked = 0;
    let ids: string[];
    try {
      ids = await this.costs.toCheck(BATCH);
    } catch (error) {
      this.logger.warn(
        `Checking evaluations' cost failed: ${messageOf(error)}`,
      );
      return 0;
    }
    for (const id of ids) {
      try {
        await this.costs.check(id);
        checked += 1;
      } catch (error) {
        this.logger.warn(
          `Evaluation ${id}'s cost couldn't be checked: ${messageOf(error)}`,
        );
        // Pylon isn't answering: the rest wait for the next round.
        if (error instanceof UsageUnavailableError) break;
      }
    }
    return checked;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
