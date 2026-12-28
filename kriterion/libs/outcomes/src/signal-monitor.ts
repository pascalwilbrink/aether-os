import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { SkillSignalsService } from './skill-signals.service.js';

export const SIGNAL_CHECKS = Symbol('SIGNAL_CHECKS');

export interface SignalChecks {
  /** 0: never (tests call `tick`). */
  intervalMs: number;
}

/** How far back the first round after a start looks for changed outcomes. */
const FIRST_LOOKBACK_MS = 86_400_000;

/**
 * Every `SIGNAL_CHECK_INTERVAL_MS`, looks for skill signals
 * (docs/skill-evolution.md, Signals) in the organizations whose outcomes
 * changed since its last round: opportunities and struggling skill
 * versions over the four weeks before now, each recorded and announced
 * once per subject and window (`SkillSignalsService`, idempotent across
 * instances).
 */
@Injectable()
export class SignalMonitor
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SignalMonitor.name);
  private timer: NodeJS.Timeout | undefined;
  private checking: Promise<unknown> | undefined;
  private lastCheck: Date | undefined;

  constructor(
    private readonly signals: SkillSignalsService,
    @Inject(SIGNAL_CHECKS) private readonly options: SignalChecks,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.checking ??= this.tick()
        .catch((error: unknown) =>
          this.logger.warn(
            `Looking for skill signals failed: ${error instanceof Error ? error.message : String(error)}`,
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

  /** One round (`since` overrides where it starts); how many signals were new. */
  async tick(now = new Date(), since?: Date): Promise<number> {
    const from =
      since ?? this.lastCheck ?? new Date(now.getTime() - FIRST_LOOKBACK_MS);
    let detected = 0;
    for (const found of await this.signals.opportunities(now, from)) {
      if (await this.record(() => this.signals.recordOpportunity(found))) {
        detected += 1;
        this.logger.log(
          `Opportunity for agent ${found.agentId} on template ${found.taskTemplateId}`,
        );
      }
    }
    for (const found of await this.signals.struggling(now, from)) {
      if (await this.record(() => this.signals.recordStruggling(found))) {
        detected += 1;
        this.logger.log(
          `Skill ${found.skillName}@${found.skillVersion} is struggling`,
        );
      }
    }
    this.lastCheck = now;
    return detected;
  }

  private async record(write: () => Promise<boolean>): Promise<boolean> {
    try {
      return await write();
    } catch (error) {
      this.logger.warn(
        `Recording a skill signal failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
