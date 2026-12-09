import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { EvaluatorsModule } from '@kriterion/evaluators';
import { TenancyModule } from '@kriterion/tenancy';

import { SuiteVersionEntity } from './suite-version.entity.js';
import { SuiteVersionMapper } from './suite-version.mapper.js';
import { SuiteVersionsController } from './suite-versions.controller.js';
import { SuiteVersionsService } from './suite-versions.service.js';
import { SuiteEntity } from './suite.entity.js';
import { SuiteMapper } from './suite.mapper.js';
import { SuitesController } from './suites.controller.js';
import { SuitesService } from './suites.service.js';

/** Suites of cases for offline evaluations, and their versions. */
@Module({
  imports: [
    TypeOrmModule.forFeature([SuiteEntity, SuiteVersionEntity]),
    TenancyModule,
    EvaluatorsModule,
  ],
  controllers: [SuitesController, SuiteVersionsController],
  providers: [
    SuitesService,
    SuiteMapper,
    SuiteVersionsService,
    SuiteVersionMapper,
  ],
  exports: [SuiteVersionsService],
})
export class SuitesModule {}
