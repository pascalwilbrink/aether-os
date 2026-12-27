import { DomainError } from '@polis/core';

export class ProjectArchivedError extends DomainError {
  constructor(projectId: string) {
    super(`Project ${projectId} is archived.`, 'PROJECT_ARCHIVED');
  }
}

export class ProjectSlugTakenError extends DomainError {
  constructor(slug: string) {
    super(
      `Slug "${slug}" is already in use in this organization.`,
      'PROJECT_SLUG_TAKEN',
    );
  }
}

export class ProjectNotArchivedError extends DomainError {
  constructor(projectId: string) {
    super(
      `Project ${projectId} must be archived before it's deleted.`,
      'PROJECT_NOT_ARCHIVED',
    );
  }
}
