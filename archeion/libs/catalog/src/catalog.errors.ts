import { ProblemException, DomainError } from '@archeion/core';
import type { PackageProblem } from '@archeion/packages';

import type { ApiTypes } from '@archeion/core';

export class CatalogArchivedError extends DomainError {
  constructor(label: string, id: string) {
    super(`${label} ${id} is archived.`, 'CATALOG_ARCHIVED');
  }
}

export class CatalogNameTakenError extends DomainError {
  constructor(label: string, name: string) {
    super(
      `${label} ${name} already exists in the organization.`,
      'CATALOG_NAME_TAKEN',
    );
  }
}

export class CatalogVersionTakenError extends DomainError {
  constructor(name: string, version: string) {
    super(`${name} already has a version ${version}.`, 'CATALOG_VERSION_TAKEN');
  }
}

export class CatalogDraftExistsError extends DomainError {
  constructor(name: string, draftId: string) {
    super(
      `${name} has a draft already (${draftId}): change it, or publish it first.`,
      'CATALOG_DRAFT_EXISTS',
    );
  }
}

export class CatalogVersionNotDraftError extends DomainError {
  constructor(versionId: string, status: ApiTypes.VersionStatus) {
    super(
      `Version ${versionId} is ${status}: only a draft changes.`,
      'CATALOG_VERSION_NOT_DRAFT',
    );
  }
}

export class CatalogVersionTransitionError extends DomainError {
  constructor(
    versionId: string,
    from: ApiTypes.VersionStatus,
    to: ApiTypes.VersionStatus,
  ) {
    super(
      `Version ${versionId} can't move from ${from} to ${to}.`,
      'CATALOG_VERSION_INVALID_TRANSITION',
    );
  }
}

/** A 409 with every problem found (`PACKAGE_INVALID`, `DEPENDENCY_UNRESOLVED`, `DEPENDENCY_CYCLE`). */
export function packageProblems(
  code: 'PACKAGE_INVALID' | 'DEPENDENCY_UNRESOLVED' | 'DEPENDENCY_CYCLE',
  detail: string,
  problems: PackageProblem[],
): ProblemException {
  return new ProblemException(409, code, detail, { problems });
}

export class CatalogShareNameTakenError extends DomainError {
  constructor(kind: string, name: string) {
    super(
      `The organization accepted another ${kind} named ${name} already: decline that one first.`,
      'CATALOG_SHARE_NAME_TAKEN',
    );
  }
}
