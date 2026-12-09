import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { Transactional } from '@kairos/core';

import { AutomationRunsService } from './automation-runs.service.js';
import { AutomationsService } from './automations.service.js';
import { dueOccurrence, nextFireAt } from './schedules.js';

export const SCHEDULE_RUNNER_OPTIONS = Symbol('SCHEDULE_RUNNER_OPTIONS');

export interface ScheduleRunnerOptions {
  /** How often due schedules are looked for; 0: never (tests call `tick`). */
  intervalMs: number;
}

/** Due schedules handled in one round at most; the rest wait for the next. */
const BATCH = 100;

/**
 * Fires scheduled automations (docs/automations.md, Schedules). Every
 * `SCHEDULE_INTERVAL_MS`, each active schedule whose `nextFireAt` has come
 * fires in a transaction of its own, the automation row locked
 * (`SKIP LOCKED`, so instances share the work and none fires one twice):
 * a run for the latest time due (times missed while Kairos was down fire
 * once, counted as `missed`), its `task.create`, and the next time. A
 * schedule that can't fire is logged and moved on to its next time, so it
 * never holds up the others.
 */
@Injectable()
export class ScheduleRunner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ScheduleRunner.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly automations: AutomationsService,
    private readonly runs: AutomationRunsService,
    @Inject(SCHEDULE_RUNNER_OPTIONS)
    private readonly options: ScheduleRunnerOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs > 0) {
      this.timer = setInterval(() => {
        this.ticking ??= this.tick()
          .catch((error: unknown) =>
            this.logger.warn(
              `Firing schedules failed: ${error instanceof Error ? error.message : String(error)}`,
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

  /** Fires every schedule due at `now`; how many fired. */
  async tick(now = new Date()): Promise<number> {
    let fired = 0;
    for (const automationId of await this.automations.dueSchedules(
      now,
      BATCH,
    )) {
      try {
        if (await this.fire(automationId, now)) fired += 1;
      } catch (error) {
        this.logger.error(
          `Schedule of automation ${automationId} failed to fire: ${error instanceof Error ? error.message : String(error)}`,
        );
        await this.skipToNext(automationId, now);
      }
    }
    return fired;
  }

  @Transactional()
  private async fire(automationId: string, now: Date): Promise<boolean> {
    const automation = await this.automations.lockDueSchedule(
      automationId,
      now,
    );
    if (!automation?.nextFireAt || automation.trigger.type !== 'schedule') {
      return false;
    }
    const { scheduledFor, missed, next } = dueOccurrence(
      automation.trigger,
      automation.nextFireAt,
      now,
    );
    await this.runs.fireSchedule(automation, scheduledFor, missed);
    await this.automations.setNextFireAt(automation.id, next);
    return true;
  }

  /** After a failure: the schedule's next time after `now`, or none. */
  @Transactional()
  private async skipToNext(automationId: string, now: Date): Promise<void> {
    try {
      const automation = await this.automations.lockDueSchedule(
        automationId,
        now,
      );
      if (automation?.trigger.type !== 'schedule') return;
      await this.automations.setNextFireAt(
        automationId,
        nextFireAt(automation.trigger, now),
      );
    } catch (error) {
      this.logger.error(
        `Schedule of automation ${automationId} could not be moved on: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
