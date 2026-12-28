import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@kriterion/core';
import { JudgementsModule } from '@kriterion/judgements';
import { SuitesModule } from '@kriterion/suites';
import { TenancyModule } from '@kriterion/tenancy';

import { EvaluationCancellations } from './evaluation-cancellations.js';
import {
  COST_MONITOR_OPTIONS,
  EvaluationCostMonitor,
  type CostMonitorOptions,
} from './evaluation-cost-monitor.js';
import { EvaluationCosts } from './evaluation-costs.js';
import { EvaluationProgress } from './evaluation-progress.js';
import { EvaluationUsage } from './evaluation-usage.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { EvaluationMapper } from './evaluation.mapper.js';
import { EvaluationsController } from './evaluations.controller.js';
import { EvaluationsService } from './evaluations.service.js';
import {
  PYLON_USAGE_OPTIONS,
  PylonEvaluationUsage,
  type PylonUsageOptions,
} from './pylon-evaluation-usage.js';

/** Offline evaluations: suite versions run against agent versions through Hephaestus, their cost from Pylon. */
@Module({
  imports: [
    TypeOrmModule.forFeature([EvaluationEntity, EvaluationResultEntity]),
    SuitesModule,
    JudgementsModule,
    TenancyModule,
  ],
  controllers: [EvaluationsController],
  providers: [
    EvaluationsService,
    EvaluationMapper,
    EvaluationProgress,
    EvaluationCancellations,
    EvaluationCosts,
    EvaluationCostMonitor,
    {
      provide: PYLON_USAGE_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PylonUsageOptions => ({
        baseUrl: config.get('PYLON_URL', { infer: true }),
      }),
    },
    { provide: EvaluationUsage, useClass: PylonEvaluationUsage },
    {
      provide: COST_MONITOR_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): CostMonitorOptions => ({
        intervalMs: config.get('EVALUATION_COST_INTERVAL_MS', { infer: true }),
      }),
    },
  ],
  exports: [EvaluationsService, EvaluationUsage],
})
export class EvaluationsModule {}
