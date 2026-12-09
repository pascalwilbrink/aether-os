import { DomainError } from '@kriterion/core';

import type { EvaluatorVersionStatus } from './evaluator-transitions.js';

export class EvaluatorArchivedError extends DomainError {
  constructor(evaluatorId: string) {
    super(`Evaluator ${evaluatorId} is archived.`, 'EVALUATOR_ARCHIVED');
  }
}

export class EvaluatorVersionConflictError extends DomainError {
  constructor(evaluatorId: string, version: number) {
    super(
      `Version ${version} already exists for evaluator ${evaluatorId}.`,
      'EVALUATOR_VERSION_CONFLICT',
    );
  }
}

export class EvaluatorVersionNotDraftError extends DomainError {
  constructor(versionId: string, status: EvaluatorVersionStatus) {
    super(
      `Evaluator version ${versionId} is ${status}: only a draft changes.`,
      'EVALUATOR_VERSION_NOT_DRAFT',
    );
  }
}

export class InvalidEvaluatorVersionTransitionError extends DomainError {
  constructor(
    versionId: string,
    from: EvaluatorVersionStatus,
    to: EvaluatorVersionStatus,
  ) {
    super(
      `Evaluator version ${versionId} can't move from ${from} to ${to}.`,
      'EVALUATOR_VERSION_INVALID_TRANSITION',
    );
  }
}

/** A judgement can't use this version: not the organization's, or a draft. */
export class EvaluatorVersionNotUsableError extends DomainError {
  constructor(versionId: string, reason: string) {
    super(
      `Evaluator version ${versionId} can't judge: ${reason}.`,
      'EVALUATOR_VERSION_NOT_USABLE',
    );
  }
}
