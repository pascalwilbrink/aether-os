import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  AgentEntity,
  CouncilEntity,
  PersonEntity,
} from '../../libs/assignees/src/index.js';
import {
  WorkActivityEntity,
  WorkArtifactEntity,
  WorkArtifactLinkEntity,
  WorkAssignmentEntity,
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  WorkDependencyEntity,
  WorkExecutionEntity,
  WorkHandoffEntity,
  WorkQueueEntity,
  WorkTemplateEntity,
  WorkItemEntity,
} from '../../libs/work-items/src/entities/index.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  WorkItemEntity,
  WorkAssignmentEntity,
  WorkDependencyEntity,
  WorkActivityEntity,
  WorkExecutionEntity,
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  WorkArtifactEntity,
  WorkArtifactLinkEntity,
  WorkHandoffEntity,
  WorkQueueEntity,
  WorkTemplateEntity,
  PersonEntity,
  AgentEntity,
  CouncilEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];
