import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@kriterion/core';
import { EvaluationsModule } from '@kriterion/evaluations';
import { JudgementsModule } from '@kriterion/judgements';

import { OutcomeFolder } from './outcome-folder.js';
import {
  OUTCOME_RETENTION,
  OutcomePruner,
  type OutcomeRetention,
} from './outcome-pruner.js';
import { OutcomesController } from './outcomes.controller.js';
import { OutcomesService } from './outcomes.service.js';
import { TaskOutcomeEntity } from './task-outcome.entity.js';
import { TaskOutcomeMapper } from './task-outcome.mapper.js';

/** Agent outcomes: folded from Hephaestus's events, read as measures (docs/outcomes.md). */
@Module({
  imports: [
    TypeOrmModule.forFeature([TaskOutcomeEntity]),
    EvaluationsModule,
    JudgementsModule,
  ],
  controllers: [OutcomesController],
  providers: [
    OutcomesService,
    TaskOutcomeMapper,
    OutcomeFolder,
    OutcomePruner,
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
  exports: [OutcomesService, OutcomePruner],
})
export class OutcomesModule {}
