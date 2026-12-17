import { DomainError } from '@ergon/core';

export class InvalidTransitionError extends DomainError {
  constructor(status: string, action: string) {
    super(
      `A work item that is ${status} can't be moved with ${action}.`,
      'INVALID_TRANSITION',
    );
  }
}

export class ReviewRequiredError extends DomainError {
  constructor(workItemId: string) {
    super(
      `Work item ${workItemId} needs review: submit it, then approve it.`,
      'REVIEW_REQUIRED',
    );
  }
}

export class ChildrenOpenError extends DomainError {
  constructor(workItemId: string) {
    super(
      `Work item ${workItemId} has children that are neither done nor cancelled.`,
      'CHILDREN_OPEN',
    );
  }
}

export class WorkItemClosedError extends DomainError {
  constructor(workItemId: string, status: string) {
    super(
      `Work item ${workItemId} is ${status} and can't be changed this way.`,
      'WORK_ITEM_CLOSED',
    );
  }
}

export class AlreadyAssignedError extends DomainError {
  constructor(role: string) {
    super(
      `The assignee already has the ${role} role here.`,
      'ALREADY_ASSIGNED',
    );
  }
}

export class SelfDependencyError extends DomainError {
  constructor() {
    super("A work item can't depend on itself.", 'SELF_DEPENDENCY');
  }
}

export class DependencyExistsError extends DomainError {
  constructor() {
    super('That dependency already exists.', 'DEPENDENCY_EXISTS');
  }
}

export class DependencyCycleError extends DomainError {
  constructor() {
    super(
      'That dependency would make the work wait for itself.',
      'DEPENDENCY_CYCLE',
    );
  }
}

export class DependencyLimitError extends DomainError {
  constructor(workItemId: string, limit: number) {
    super(
      `Work item ${workItemId} already has ${limit} dependencies.`,
      'DEPENDENCY_LIMIT',
    );
  }
}

export class CommentDeletedError extends DomainError {
  constructor(commentId: string) {
    super(`Comment ${commentId} was deleted.`, 'COMMENT_DELETED');
  }
}

export class ArtifactAlreadyLinkedError extends DomainError {
  constructor(role: string) {
    super(
      `That artifact is already linked to the work item as ${role}.`,
      'ARTIFACT_ALREADY_LINKED',
    );
  }
}

export class ArtifactLimitError extends DomainError {
  constructor(workItemId: string, limit: number) {
    super(
      `Work item ${workItemId} already has ${limit} artifacts.`,
      'ARTIFACT_LIMIT',
    );
  }
}

export class HandoffPendingError extends DomainError {
  constructor(handoffId: string) {
    super(
      `Handoff ${handoffId} is still waiting for a decision.`,
      'HANDOFF_PENDING',
    );
  }
}

export class HandoffResolvedError extends DomainError {
  constructor(handoffId: string, status: string) {
    super(`Handoff ${handoffId} was already ${status}.`, 'HANDOFF_RESOLVED');
  }
}

export class WorkQueueExistsError extends DomainError {
  constructor(name: string) {
    super(
      `A work queue named "${name}" exists already here.`,
      'WORK_QUEUE_EXISTS',
    );
  }
}

export class WorkQueueLimitError extends DomainError {
  constructor(limit: number) {
    super(`At most ${limit} work queues per project.`, 'WORK_QUEUE_LIMIT');
  }
}

export class WorkTemplateExistsError extends DomainError {
  constructor(name: string) {
    super(
      `A work template named "${name}" exists already here.`,
      'WORK_TEMPLATE_EXISTS',
    );
  }
}

export class WorkTemplateArchivedError extends DomainError {
  constructor(templateId: string) {
    super(`Work template ${templateId} is archived.`, 'WORK_TEMPLATE_ARCHIVED');
  }
}
