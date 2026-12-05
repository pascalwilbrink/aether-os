import { HttpStatus } from '@nestjs/common';

import { DomainError, ProblemException } from '@themis/core';

import type { PolicyProblem } from '@themis/rego';

import type { PolicySetVersionStatus } from './policy-set-transitions.js';

export class PolicySetArchivedError extends DomainError {
  constructor(policySetId: string) {
    super(`Policy set ${policySetId} is archived.`, 'POLICY_SET_ARCHIVED');
  }
}

export class PolicySetVersionConflictError extends DomainError {
  constructor(policySetId: string, version: number) {
    super(
      `Version ${version} already exists for policy set ${policySetId}.`,
      'POLICY_SET_VERSION_CONFLICT',
    );
  }
}

export class PolicySetVersionNotDraftError extends DomainError {
  constructor(versionId: string, status: PolicySetVersionStatus) {
    super(
      `Policy set version ${versionId} is ${status}: only a draft changes.`,
      'POLICY_SET_VERSION_NOT_DRAFT',
    );
  }
}

export class InvalidPolicySetVersionTransitionError extends DomainError {
  constructor(
    versionId: string,
    from: PolicySetVersionStatus,
    to: PolicySetVersionStatus,
  ) {
    super(
      `Policy set version ${versionId} can't move from ${from} to ${to}.`,
      'POLICY_SET_VERSION_INVALID_TRANSITION',
    );
  }
}

/** An agent version can't pin this policy set version (Agora's check). */
export class PolicySetVersionNotPinnableError extends DomainError {
  constructor(versionId: string, reason: string) {
    super(
      `Policy set version ${versionId} can't be pinned: ${reason}.`,
      'POLICY_SET_VERSION_NOT_PINNABLE',
    );
  }
}

/** OPA, or Themis's own rules, refused a version being published (422). */
export class PolicyCheckFailedError extends ProblemException {
  constructor(problems: PolicyProblem[]) {
    super(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'POLICY_CHECK_FAILED',
      `The policy set version didn't pass its checks (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}).`,
      { problems },
    );
  }
}
