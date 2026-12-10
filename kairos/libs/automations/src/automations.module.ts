import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@kairos/core';

import { TenancyModule } from '@kairos/tenancy';

import { AutomationRunEntity } from './automation-run.entity.js';
import { AutomationEntity } from './automation.entity.js';
import { AutomationMapper } from './automation.mapper.js';
import { AutomationRunsService } from './automation-runs.service.js';
import { AutomationsController } from './automations.controller.js';
import { AutomationsService } from './automations.service.js';
import { ErgonClient } from './ergon-client.js';
import { AutomationEventsController } from './events/automation-events.controller.js';
import { EventTriggersListener } from './events/event-triggers.listener.js';
import { WorkReader } from './work-reader.js';
import { WorkflowRunEntity } from './workflows/workflow-run.entity.js';
import {
  WORKFLOW_RUNNER_OPTIONS,
  WorkflowRunner,
  type WorkflowRunnerOptions,
} from './workflows/workflow-runner.js';
import { WorkflowRunsService } from './workflows/workflow-runs.service.js';
import { WorkflowStepRunEntity } from './workflows/workflow-step-run.entity.js';
import { WorkflowTaskCancellationEntity } from './workflows/workflow-task-cancellation.entity.js';
import { WorkflowTaskCancellations } from './workflows/workflow-task-cancellations.js';
import { WorkflowVersionEntity } from './workflows/workflow-version.entity.js';
import { WorkflowEntity } from './workflows/workflow.entity.js';
import { WorkflowMapper } from './workflows/workflow.mapper.js';
import { WorkflowsController } from './workflows/workflows.controller.js';
import { WorkflowsService } from './workflows/workflows.service.js';
import {
  SCHEDULE_RUNNER_OPTIONS,
  ScheduleRunner,
  type ScheduleRunnerOptions,
} from './schedule-runner.js';
import {
  ERGON_CLIENT_OPTIONS,
  HttpErgonClient,
  type ErgonClientOptions,
} from './http-ergon.client.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AutomationEntity,
      AutomationRunEntity,
      WorkflowEntity,
      WorkflowVersionEntity,
      WorkflowRunEntity,
      WorkflowStepRunEntity,
      WorkflowTaskCancellationEntity,
    ]),
    TenancyModule,
  ],
  controllers: [
    AutomationsController,
    AutomationEventsController,
    WorkflowsController,
  ],
  providers: [
    AutomationsService,
    AutomationRunsService,
    AutomationMapper,
    EventTriggersListener,
    WorkReader,
    WorkflowsService,
    WorkflowRunsService,
    WorkflowMapper,
    WorkflowTaskCancellations,
    WorkflowRunner,
    {
      provide: WORKFLOW_RUNNER_OPTIONS,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<Env, true>,
      ): WorkflowRunnerOptions => ({
        intervalMs: config.get('WORKFLOW_INTERVAL_MS', { infer: true }),
      }),
    },
    {
      provide: ERGON_CLIENT_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ErgonClientOptions => ({
        baseUrl: config.get('ERGON_URL', { infer: true }),
      }),
    },
    { provide: ErgonClient, useClass: HttpErgonClient },
    ScheduleRunner,
    {
      provide: SCHEDULE_RUNNER_OPTIONS,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<Env, true>,
      ): ScheduleRunnerOptions => ({
        intervalMs: config.get('SCHEDULE_INTERVAL_MS', { infer: true }),
      }),
    },
  ],
  exports: [
    AutomationsService,
    AutomationRunsService,
    ScheduleRunner,
    WorkflowsService,
    WorkflowRunsService,
    WorkflowRunner,
  ],
})
export class AutomationsModule {}
