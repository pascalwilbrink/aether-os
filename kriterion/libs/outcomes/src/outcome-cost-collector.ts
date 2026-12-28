import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { EvaluationUsage } from '@kriterion/evaluations';

import { OutcomesService } from './outcomes.service.js';

export const OUTCOME_COSTS = Symbol('OUTCOME_COSTS');

export interface OutcomeCosts {
  /** 0: never (tests call `tick`). */
  intervalMs: number;
  /** How long after a task finished its cost is read, so its last calls are metered. */
  settleMs: number;
}

/** Tasks per round (Pylon takes 100 per request). */
const BATCH = 500;

/**
 * Reads finished tasks' cost from Pylon every `OUTCOME_COST_INTERVAL_MS`
 * (`EvaluationUsage.ownByTask`: each task's own calls, without its
 * subtasks', so a tree's cost isn't counted twice), a batch at a time, the
 * oldest first; a task without calls cost 0, one whose model has no price
 * stays unknown. Pylon not answering ends the round, tried again next
 * time. A retried task's later end clears its cost (`OutcomeFolder`), so
 * it's read again.
 */
@Injectable()
export class OutcomeCostCollector
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutcomeCostCollector.name);
  private timer: NodeJS.Timeout | undefined;
  private collecting: Promise<unknown> | undefined;

  constructor(
    private readonly outcomes: OutcomesService,
    private readonly usage: EvaluationUsage,
    @Inject(OUTCOME_COSTS) private readonly options: OutcomeCosts,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.collecting ??= this.tick()
        .catch((error: unknown) =>
          this.logger.warn(
            `Reading outcomes' cost failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.collecting = undefined;
        });
    }, this.options.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.collecting;
  }

  /** One round; how many outcomes' cost was recorded. */
  async tick(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.options.settleMs);
    const pending = await this.outcomes.costsPending(before, BATCH);
    const byOrganization = new Map<string, string[]>();
    for (const { taskId, organizationId } of pending) {
      byOrganization.set(organizationId, [
        ...(byOrganization.get(organizationId) ?? []),
        taskId,
      ]);
    }
    let recorded = 0;
    for (const [organizationId, taskIds] of byOrganization) {
      const usage = await this.usage.ownByTask(organizationId, taskIds);
      for (const taskId of taskIds) {
        const cost = usage.has(taskId) ? usage.get(taskId)!.costUsd : '0';
        await this.outcomes.recordCost(taskId, cost, now, before);
        recorded += 1;
      }
    }
    return recorded;
  }
}
