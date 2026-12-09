import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TenancyModule } from '@kriterion/tenancy';

import { EvaluatorVersionEntity } from './evaluator-version.entity.js';
import { EvaluatorVersionMapper } from './evaluator-version.mapper.js';
import { EvaluatorVersionsController } from './evaluator-versions.controller.js';
import { EvaluatorVersionsService } from './evaluator-versions.service.js';
import { EvaluatorEntity } from './evaluator.entity.js';
import { EvaluatorMapper } from './evaluator.mapper.js';
import { EvaluatorsController } from './evaluators.controller.js';
import { EvaluatorsService } from './evaluators.service.js';

/** Evaluators and their versions. */
@Module({
  imports: [
    TypeOrmModule.forFeature([EvaluatorEntity, EvaluatorVersionEntity]),
    TenancyModule,
  ],
  controllers: [EvaluatorsController, EvaluatorVersionsController],
  providers: [
    EvaluatorsService,
    EvaluatorMapper,
    EvaluatorVersionsService,
    EvaluatorVersionMapper,
  ],
  exports: [EvaluatorVersionsService],
})
export class EvaluatorsModule {}
