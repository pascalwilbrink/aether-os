import { ServiceUnavailableException } from '@nestjs/common';

import { DomainError } from '@themis/core';

export class OrganizationSuspendedError extends DomainError {
  constructor(organizationId: string) {
    super(
      `Organization ${organizationId} is suspended: its policies can't be changed.`,
      'ORGANIZATION_SUSPENDED',
    );
  }
}

export class ProjectArchivedError extends DomainError {
  constructor(projectId: string) {
    super(
      `Project ${projectId} is archived: its policies can't be changed.`,
      'PROJECT_ARCHIVED',
    );
  }
}

/** Polis couldn't be asked (503). */
export class PolisUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(`Themis: Polis can't be reached right now (${reason}). Try again.`);
  }
}
