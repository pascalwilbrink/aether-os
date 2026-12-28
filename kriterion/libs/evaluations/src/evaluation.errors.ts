import { ServiceUnavailableException } from '@nestjs/common';

import { DomainError } from '@kriterion/core';

/** More tasks than one evaluation may create. */
export class EvaluationTooLargeError extends DomainError {
  constructor(tasks: number, max: number) {
    super(
      `The evaluation would create ${tasks} tasks; at most ${max} (cases times repetitions).`,
      'EVALUATION_TOO_LARGE',
    );
  }
}

/** A completed evaluation can't be cancelled. */
export class EvaluationCompletedError extends DomainError {
  constructor(evaluationId: string) {
    super(
      `Evaluation ${evaluationId} has completed: there's nothing to cancel.`,
      'EVALUATION_COMPLETED',
    );
  }
}

/** Pylon couldn't be asked what an evaluation cost (503). */
export class UsageUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(
      `Kriterion: Pylon can't be reached right now (${reason}). Try again.`,
    );
  }
}

/**
 * Hephaestus finished a task Kriterion asked for before Kriterion heard it
 * was created (its `task.created` not handled yet): thrown so the consumer
 * retries the event.
 */
export class TaskNotSeenYetError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} isn't known to an evaluation yet`);
  }
}

/** A completed comparison can't be cancelled. */
export class ComparisonCompletedError extends DomainError {
  constructor(comparisonId: string) {
    super(
      `Comparison ${comparisonId} has completed: there's nothing to cancel.`,
      'COMPARISON_COMPLETED',
    );
  }
}
