import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { PoliciesModule } from '@hephaestus/policies';
import { TemplatesModule } from '@hephaestus/templates';
import { TasksModule } from '@hephaestus/tasks';
import { TenancyModule } from '@hephaestus/tenancy';

import { ArtifactEntity } from './artifact.entity.js';
import { ArtifactMapper } from './artifact.mapper.js';
import { ArtifactsController } from './artifacts.controller.js';
import { ArtifactsService } from './artifacts.service.js';
import { PlannedTasksController } from './planned-tasks.controller.js';
import { ReviewsService } from './reviews.service.js';
import { TaskCommands } from './task-commands.js';
import { TaskPlansService } from './task-plans.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ArtifactEntity]),
    PoliciesModule,
    TasksModule,
    TemplatesModule,
    TenancyModule,
  ],
  controllers: [ArtifactsController, PlannedTasksController],
  providers: [
    ArtifactsService,
    ReviewsService,
    TaskPlansService,
    TaskCommands,
    ArtifactMapper,
  ],
  exports: [ArtifactsService, TaskPlansService],
})
export class ArtifactsModule {}
