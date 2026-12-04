import { ServiceUnavailableException } from '@nestjs/common';

import { DomainError } from '@loculus/core';

export class OrganizationSuspendedError extends DomainError {
  constructor(organizationId: string) {
    super(
      `Organization ${organizationId} is suspended: files can't be uploaded to it.`,
      'ORGANIZATION_SUSPENDED',
    );
  }
}

export class ProjectArchivedError extends DomainError {
  constructor(projectId: string) {
    super(
      `Project ${projectId} is archived: files can't be uploaded to it.`,
      'PROJECT_ARCHIVED',
    );
  }
}

/** Polis couldn't be asked (503). */
export class PolisUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(`Loculus: Polis can't be reached right now (${reason}). Try again.`);
  }
}
