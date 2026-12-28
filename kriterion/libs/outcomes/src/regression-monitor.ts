import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import type { RegressionMeasure } from './agent-version-regression.entity.js';
import { OutcomesService } from './outcomes.service.js';
import { RegressionsService } from './regressions.service.js';

export const REGRESSION_CHECKS = Symbol('REGRESSION_CHECKS');

export interface RegressionChecks {
  /** 0: never (tests call `tick`). */
  intervalMs: number;
}

/** The measures a regression is told on (docs/outcomes.md, Regressions are told). */
export const REGRESSION_MEASURES: readonly RegressionMeasure[] = [
  'successRate',
  'firstRoundPassRate',
];

/** How far back the first check after a start looks. */
const FIRST_LOOKBACK_MS = 86_400_000;

/**
 * Every `REGRESSION_CHECK_INTERVAL_MS`, compares the latest version of each
 * agent whose outcomes changed since the last check with the version before
 * it, across the organization (`OutcomesService.comparison`); a version
 * clearly worse on a measure is recorded and announced once
 * (`RegressionsService.record`, idempotent across instances).
 */
@Injectable()
export class RegressionMonitor
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RegressionMonitor.name);
  private timer: NodeJS.Timeout | undefined;
  private checking: Promise<unknown> | undefined;
  private lastCheck: Date | undefined;

  constructor(
    private readonly outcomes: OutcomesService,
    private readonly regressions: RegressionsService,
    @Inject(REGRESSION_CHECKS) private readonly options: RegressionChecks,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.checking ??= this.tick()
        .catch((error: unknown) =>
          this.logger.warn(
            `Checking for regressions failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.checking = undefined;
        });
    }, this.options.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.checking;
  }

  /** One round (`since` overrides where it starts); how many regressions were new. */
  async tick(now = new Date(), since?: Date): Promise<number> {
    const from =
      since ?? this.lastCheck ?? new Date(now.getTime() - FIRST_LOOKBACK_MS);
    const agents = await this.outcomes.agentsChangedSince(from);
    let detected = 0;
    for (const agent of agents) {
      try {
        detected += await this.check(agent.organizationId, agent.agentId);
      } catch (error) {
        this.logger.warn(
          `Checking agent ${agent.agentId} for regressions failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    this.lastCheck = now;
    return detected;
  }

  /** The agent's latest version against the one before; how many regressions were new. */
  async check(organizationId: string, agentId: string): Promise<number> {
    let comparison;
    try {
      comparison = await this.outcomes.comparison(organizationId, agentId, {});
    } catch (error) {
      if (error instanceof NotFoundException) return 0;
      throw error;
    }
    const { version, against } = comparison;
    if (!against) return 0;
    let detected = 0;
    for (const measure of REGRESSION_MEASURES) {
      const verdict = comparison.verdicts.find(
        (entry) => entry.measure === measure,
      )?.verdict;
      if (verdict !== 'worse') continue;
      const rate = version.measures[measure];
      const previous = against.measures[measure];
      const recorded = await this.regressions.record({
        organizationId,
        agentId,
        agentVersionId: version.agentVersionId,
        previousAgentVersionId: against.agentVersionId,
        measure,
        version: { hits: rate.hits, count: rate.count },
        previous: { hits: previous.hits, count: previous.count },
        sameTemplates: comparison.sameTemplates,
      });
      if (recorded) {
        detected += 1;
        this.logger.log(
          `Agent version ${version.agentVersionId} regressed on ${measure}`,
        );
      }
    }
    return detected;
  }
}
