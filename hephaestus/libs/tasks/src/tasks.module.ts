import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgentsModule } from '@hephaestus/agents';
import { ServiceTokens, type Env } from '@hephaestus/core';
import { ModelsModule } from '@hephaestus/models';
import { TenancyModule } from '@hephaestus/tenancy';

import { TaskEntity } from './task.entity.js';
import { TaskMapper } from './task.mapper.js';
import { TaskBriefsController } from './task-briefs.controller.js';
import { TasksController } from './tasks.controller.js';
import { TaskSpecs } from './task-spec.js';
import { TaskBudgetsService } from './task-budgets.service.js';
import {
  NoTaskContextSource,
  SeshatTaskContextSource,
  TaskContextSource,
} from './task-context.js';
import {
  EvaluatorPins,
  KriterionEvaluatorPins,
  NoEvaluatorPins,
} from './evaluator-pins.js';
import {
  ArcheionScaffoldPins,
  NoScaffoldPins,
  ScaffoldPins,
} from './scaffold-pins.js';
import { TaskQueue } from './task-queue.js';
import { OrganizationDeletionTasks } from './organization-deletion-tasks.js';
import { TasksService } from './tasks.service.js';
import { TaskFeedbackEntity } from './feedback/task-feedback.entity.js';
import { TaskFeedbackController } from './feedback/task-feedback.controller.js';
import { TaskFeedbackService } from './feedback/task-feedback.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskEntity, TaskFeedbackEntity]),
    TenancyModule,
    AgentsModule,
    ModelsModule,
  ],
  controllers: [TasksController, TaskFeedbackController, TaskBriefsController],
  providers: [
    OrganizationDeletionTasks,
    TasksService,
    TaskFeedbackService,
    TaskMapper,
    TaskQueue,
    TaskBudgetsService,
    TaskSpecs,
    {
      // Pinning knowledge on tasks needs Seshat (docs/tasks.md, `context`).
      provide: TaskContextSource,
      inject: [ConfigService, ServiceTokens],
      useFactory: (config: ConfigService<Env, true>, tokens: ServiceTokens) => {
        const url = config.get('SESHAT_URL', { infer: true });
        return url
          ? new SeshatTaskContextSource(url, tokens)
          : new NoTaskContextSource();
      },
    },
    {
      // Judge checks pin Kriterion's evaluator versions (kriterion/CLAUDE.md).
      provide: EvaluatorPins,
      inject: [ConfigService, ServiceTokens],
      useFactory: (config: ConfigService<Env, true>, tokens: ServiceTokens) => {
        const url = config.get('KRITERION_URL', { infer: true });
        return url
          ? new KriterionEvaluatorPins(url, tokens)
          : new NoEvaluatorPins();
      },
    },
    {
      // Scaffolds are Archeion's templates (../docs/archeion.md).
      provide: ScaffoldPins,
      inject: [ConfigService, ServiceTokens],
      useFactory: (config: ConfigService<Env, true>, tokens: ServiceTokens) => {
        const url = config.get('ARCHEION_URL', { infer: true });
        return url
          ? new ArcheionScaffoldPins(url, tokens)
          : new NoScaffoldPins();
      },
    },
  ],
  exports: [
    TaskBudgetsService,
    TasksService,
    TaskQueue,
    TaskContextSource,
    EvaluatorPins,
    ScaffoldPins,
    TaskSpecs,
    TaskFeedbackService,
  ],
})
export class TasksModule {}
