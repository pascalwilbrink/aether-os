import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@kriterion/core';
import { EvaluatorsModule } from '@kriterion/evaluators';

import { Judge } from './judge.js';
import { JudgementEntity } from './judgement.entity.js';
import { JudgementMapper } from './judgement.mapper.js';
import { JudgementsController } from './judgements.controller.js';
import { JudgementsService } from './judgements.service.js';
import { PylonJudge } from './pylon-judge.js';

/** Judgements of `judge` criteria, through Pylon. */
@Module({
  imports: [TypeOrmModule.forFeature([JudgementEntity]), EvaluatorsModule],
  controllers: [JudgementsController],
  providers: [
    JudgementsService,
    JudgementMapper,
    {
      provide: Judge,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new PylonJudge({
          url: config.get('PYLON_URL', { infer: true }),
          timeoutMs: config.get('JUDGE_TIMEOUT_MS', { infer: true }),
        }),
    },
  ],
  exports: [JudgementsService],
})
export class JudgementsModule {}
