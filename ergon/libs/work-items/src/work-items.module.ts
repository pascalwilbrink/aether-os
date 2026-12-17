import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AssigneesModule } from '@ergon/assignees';
import { TenancyModule } from '@ergon/tenancy';

import {
  WorkActivityEntity,
  WorkAssignmentEntity,
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  WorkDependencyEntity,
  WorkExecutionEntity,
  WorkItemEntity,
} from './entities/index.js';
import { AssigneeEventsListener } from './assignee-events.listener.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkAssignmentsController } from './work-assignments.controller.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import { WorkCommentMapper } from './work-comment.mapper.js';
import { WorkCommentsController } from './work-comments.controller.js';
import { WorkCommentsService } from './work-comments.service.js';
import { WorkDependenciesController } from './work-dependencies.controller.js';
import { WorkDependenciesService } from './work-dependencies.service.js';
import { WorkExecutionsService } from './work-executions.service.js';
import { WorkItemMapper } from './work-item.mapper.js';
import { WorkItemStore } from './work-item.store.js';
import { WorkItemsController } from './work-items.controller.js';
import { WorkItemsService } from './work-items.service.js';

/** Work items, their assignments, dependencies, comments and activity (ergon/CLAUDE.md). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      WorkItemEntity,
      WorkAssignmentEntity,
      WorkCommentEntity,
      WorkCommentRevisionEntity,
      WorkDependencyEntity,
      WorkActivityEntity,
      WorkExecutionEntity,
    ]),
    TenancyModule,
    AssigneesModule,
  ],
  controllers: [
    WorkItemsController,
    WorkAssignmentsController,
    WorkCommentsController,
    WorkDependenciesController,
  ],
  providers: [
    AssigneeEventsListener,
    WorkAccess,
    WorkActivityService,
    WorkAssignmentsService,
    WorkCommentMapper,
    WorkCommentsService,
    WorkDependenciesService,
    WorkExecutionsService,
    WorkItemMapper,
    WorkItemStore,
    WorkItemsService,
  ],
  exports: [WorkItemsService, WorkAssignmentsService, WorkDependenciesService],
})
export class WorkItemsModule {}
