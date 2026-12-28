import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ServiceTokens, type Env } from '@kriterion/core';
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
import { SuitesFromTasks } from './suites-from-tasks.js';
import { SuiteCommands } from './suite-commands.js';
import {
  HttpTaskBriefs,
  NoTaskBriefs,
  TASK_BRIEFS_OPTIONS,
  TaskBriefs,
  type TaskBriefsOptions,
} from './task-briefs.js';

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
    SuitesFromTasks,
    SuiteCommands,
    {
      provide: TASK_BRIEFS_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): TaskBriefsOptions => ({
        baseUrl: config.get('HEPHAESTUS_URL', { infer: true }) ?? '',
      }),
    },
    {
      provide: TaskBriefs,
      inject: [TASK_BRIEFS_OPTIONS, ServiceTokens],
      useFactory: (options: TaskBriefsOptions, tokens: ServiceTokens) =>
        options.baseUrl
          ? new HttpTaskBriefs(options, tokens)
          : new NoTaskBriefs(),
    },
  ],
  exports: [SuiteVersionsService],
})
export class SuitesModule {}
