import {
  EvaluationUsage,
  UsageUnavailableError,
  type TaskUsage,
} from '@kriterion/evaluations';

/**
 * Pylon's usage without Pylon: `tasks` holds each task's usage (a task
 * left out made no calls); `unavailable` makes it throw as Pylon not
 * answering would. Records the task IDs of every call.
 */
export class FakeUsage extends EvaluationUsage {
  readonly tasks = new Map<string, TaskUsage>();
  readonly calls: string[][] = [];
  unavailable = false;

  /** A task's calls, costing `costUsd` (null: a model without a price). */
  spend(taskId: string, costUsd: string | null, modelCalls = 1): void {
    this.tasks.set(taskId, {
      modelCalls,
      inputTokens: 100 * modelCalls,
      outputTokens: 10 * modelCalls,
      costUsd,
    });
  }

  ownByTask(
    organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>> {
    return this.byTask(organizationId, taskIds);
  }

  byTask(
    _organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>> {
    this.calls.push([...taskIds]);
    if (this.unavailable) {
      return Promise.reject(new UsageUnavailableError('test'));
    }
    return Promise.resolve(
      new Map(
        taskIds.flatMap((taskId) => {
          const usage = this.tasks.get(taskId);
          return usage ? [[taskId, usage] as const] : [];
        }),
      ),
    );
  }
}
