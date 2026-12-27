import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AssigneesModule } from '@ergon/assignees';
import { TenancyModule } from '@ergon/tenancy';

import {
  WorkActivityEntity,
  WorkArtifactEntity,
  WorkArtifactLinkEntity,
  WorkHandoffEntity,
  WorkQueueEntity,
  WorkTemplateEntity,
  WorkAssignmentEntity,
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  WorkDependencyEntity,
  WorkExecutionEntity,
  WorkItemEntity,
} from './entities/index.js';
import { ArtifactEventsListener } from './artifact-events.listener.js';
import { AssigneeEventsListener } from './assignee-events.listener.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkArtifactMapper } from './work-artifact.mapper.js';
import { WorkArtifactsController } from './work-artifacts.controller.js';
import { WorkArtifactsService } from './work-artifacts.service.js';
import { WorkHandoffMapper } from './work-handoff.mapper.js';
import { WorkHandoffsController } from './work-handoffs.controller.js';
import { WorkHandoffsService } from './work-handoffs.service.js';
import { WorkToolsController } from './tools/work-tools.controller.js';
import { WorkAssignmentsController } from './work-assignments.controller.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import { WorkCommentMapper } from './work-comment.mapper.js';
import { WorkCommentsController } from './work-comments.controller.js';
import { WorkCommentsService } from './work-comments.service.js';
import { WorkDependenciesController } from './work-dependencies.controller.js';
import { WorkDependenciesService } from './work-dependencies.service.js';
import { WorkExecutionsService } from './work-executions.service.js';
import { WorkTemplateMapper } from './work-template.mapper.js';
import { WorkTemplatesController } from './work-templates.controller.js';
import { WorkTemplatesService } from './work-templates.service.js';
import { WorkPurge } from './work-purge.js';
import { WorkQueueMapper } from './work-queue.mapper.js';
import { WorkQueuesController } from './work-queues.controller.js';
import { WorkQueuesService } from './work-queues.service.js';
import { WorkItemCommands } from './work-item-commands.js';
import { WorkItemMapper } from './work-item.mapper.js';
import { WorkItemStore } from './work-item.store.js';
import { WorkItemsController } from './work-items.controller.js';
import { WorkItemsService } from './work-items.service.js';

/** Work items, their assignments, dependencies, comments, artifacts and activity (ergon/CLAUDE.md). */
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
      WorkArtifactEntity,
      WorkArtifactLinkEntity,
      WorkHandoffEntity,
      WorkQueueEntity,
      WorkTemplateEntity,
    ]),
    TenancyModule,
    AssigneesModule,
  ],
  controllers: [
    WorkItemsController,
    WorkAssignmentsController,
    WorkCommentsController,
    WorkArtifactsController,
    WorkHandoffsController,
    WorkToolsController,
    WorkDependenciesController,
    WorkQueuesController,
    WorkTemplatesController,
  ],
  providers: [
    ArtifactEventsListener,
    AssigneeEventsListener,
    WorkAccess,
    WorkActivityService,
    WorkArtifactMapper,
    WorkArtifactsService,
    WorkHandoffMapper,
    WorkHandoffsService,
    WorkAssignmentsService,
    WorkCommentMapper,
    WorkCommentsService,
    WorkDependenciesService,
    WorkExecutionsService,
    WorkItemCommands,
    WorkItemMapper,
    WorkItemStore,
    WorkItemsService,
    WorkQueueMapper,
    WorkQueuesService,
    WorkTemplateMapper,
    WorkTemplatesService,
    WorkPurge,
  ],
  exports: [WorkItemsService, WorkAssignmentsService, WorkDependenciesService],
})
export class WorkItemsModule {}
