import { DomainError } from '@polis/core';

export class OrganizationSlugTakenError extends DomainError {
  constructor(slug: string) {
    super(`Slug "${slug}" is already in use.`, 'ORGANIZATION_SLUG_TAKEN');
  }
}

export class OrganizationDeletedError extends DomainError {
  constructor(organizationId: string) {
    super(
      `Organization ${organizationId} has been deleted.`,
      'ORGANIZATION_DELETED',
    );
  }
}

export class ConfirmationMismatchError extends DomainError {
  constructor() {
    super(
      "The slug typed to confirm isn't the organization's.",
      'CONFIRMATION_MISMATCH',
    );
  }
}

export class OrganizationSuspendedError extends DomainError {
  constructor(organizationId: string) {
    super(
      `Organization ${organizationId} is suspended and can't be changed.`,
      'ORGANIZATION_SUSPENDED',
    );
  }
}
