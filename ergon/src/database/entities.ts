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
  WorkAssignmentEntity,
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  WorkDependencyEntity,
  WorkExecutionEntity,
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
  PersonEntity,
  AgentEntity,
  CouncilEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];
