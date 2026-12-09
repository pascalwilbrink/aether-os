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
