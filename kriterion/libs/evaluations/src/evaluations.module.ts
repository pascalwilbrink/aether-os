import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { JudgementsModule } from '@kriterion/judgements';
import { SuitesModule } from '@kriterion/suites';
import { TenancyModule } from '@kriterion/tenancy';

import { EvaluationProgress } from './evaluation-progress.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { EvaluationMapper } from './evaluation.mapper.js';
import { EvaluationsController } from './evaluations.controller.js';
import { EvaluationsService } from './evaluations.service.js';

/** Offline evaluations: suite versions run against agent versions through Hephaestus. */
@Module({
  imports: [
    TypeOrmModule.forFeature([EvaluationEntity, EvaluationResultEntity]),
    SuitesModule,
    JudgementsModule,
    TenancyModule,
  ],
  controllers: [EvaluationsController],
  providers: [EvaluationsService, EvaluationMapper, EvaluationProgress],
})
export class EvaluationsModule {}
