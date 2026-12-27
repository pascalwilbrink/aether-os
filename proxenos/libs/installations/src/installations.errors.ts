import { DomainError } from '@proxenos/core';

export class InstallationNotActiveError extends DomainError {
  constructor(installationId: string) {
    super(
      `Installation ${installationId} is suspended or uninstalled on GitHub.`,
      'INSTALLATION_NOT_ACTIVE',
    );
  }
}

export class RepositoryUnavailableError extends DomainError {
  constructor(repositoryId: string) {
    super(
      `Repository ${repositoryId} isn't covered by an active installation any more.`,
      'REPOSITORY_UNAVAILABLE',
    );
  }
}

/** GitHub Apps create repositories only in organizations, never on a person's account. */
export class InstallationNotOrganizationError extends DomainError {
  constructor(installationId: string) {
    super(
      `Installation ${installationId} is on a personal GitHub account: a GitHub App can only create repositories in an organization.`,
      'INSTALLATION_NOT_ORGANIZATION',
    );
  }
}

/** GitHub made the repository, but the installation's selection leaves it out. */
export class RepositoryNotCoveredError extends DomainError {
  constructor(fullName: string) {
    super(
      `GitHub created ${fullName}, but the installation doesn't cover it: add it to the installation's repositories on GitHub, then sync.`,
      'REPOSITORY_NOT_COVERED',
    );
  }
}

/** The same `Idempotency-Key` for a different repository. */
export class IdempotencyKeyReusedError extends DomainError {
  constructor() {
    super(
      'This Idempotency-Key was used for another repository: use a new key.',
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
}
