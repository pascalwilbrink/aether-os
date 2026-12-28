import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@kriterion/core';
import { EvaluationsModule } from '@kriterion/evaluations';
import { JudgementsModule } from '@kriterion/judgements';

import {
  OUTCOME_COSTS,
  OutcomeCostCollector,
  type OutcomeCosts,
} from './outcome-cost-collector.js';
import { OutcomeFolder } from './outcome-folder.js';
import {
  OUTCOME_RETENTION,
  OutcomePruner,
  type OutcomeRetention,
} from './outcome-pruner.js';
import { AgentVersionRegressionEntity } from './agent-version-regression.entity.js';
import {
  REGRESSION_CHECKS,
  RegressionMonitor,
  type RegressionChecks,
} from './regression-monitor.js';
import { RegressionsService } from './regressions.service.js';
import {
  SIGNAL_CHECKS,
  SignalMonitor,
  type SignalChecks,
} from './signal-monitor.js';
import { SkillSignalEntity } from './skill-signal.entity.js';
import { SkillSignalsService } from './skill-signals.service.js';
import { OutcomesController } from './outcomes.controller.js';
import { OutcomesService } from './outcomes.service.js';
import { TaskOutcomeEntity } from './task-outcome.entity.js';
import { TaskOutcomeMapper } from './task-outcome.mapper.js';

/** Agent outcomes: folded from Hephaestus's events, read as measures, regressions told (docs/outcomes.md). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TaskOutcomeEntity,
      AgentVersionRegressionEntity,
      SkillSignalEntity,
    ]),
    EvaluationsModule,
    JudgementsModule,
  ],
  controllers: [OutcomesController],
  providers: [
    OutcomesService,
    TaskOutcomeMapper,
    OutcomeFolder,
    OutcomePruner,
    RegressionsService,
    RegressionMonitor,
    SkillSignalsService,
    SignalMonitor,
    OutcomeCostCollector,
    {
      provide: OUTCOME_COSTS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): OutcomeCosts => ({
        intervalMs: config.get('OUTCOME_COST_INTERVAL_MS', { infer: true }),
        settleMs: config.get('OUTCOME_COST_SETTLE_MS', { infer: true }),
      }),
    },
    {
      provide: REGRESSION_CHECKS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): RegressionChecks => ({
        intervalMs: config.get('REGRESSION_CHECK_INTERVAL_MS', { infer: true }),
      }),
    },
    {
      provide: SIGNAL_CHECKS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): SignalChecks => ({
        intervalMs: config.get('SIGNAL_CHECK_INTERVAL_MS', { infer: true }),
      }),
    },
    {
      provide: OUTCOME_RETENTION,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): OutcomeRetention => ({
        retentionMs:
          config.get('OUTCOME_RETENTION_DAYS', { infer: true }) * 86_400_000,
        pruneIntervalMs: config.get('OUTCOME_PRUNE_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
  ],
  exports: [
    OutcomesService,
    OutcomePruner,
    RegressionMonitor,
    SignalMonitor,
    OutcomeCostCollector,
  ],
})
export class OutcomesModule {}
