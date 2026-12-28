/** What one task tree's model calls cost (Pylon's usage). */
export interface TaskUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  /** Null when a call's model has no price. */
  costUsd: string | null;
}

/**
 * Where an evaluation's cost comes from: Pylon's usage, by task tree (an
 * evaluation's tasks are top-level tasks, each its own tree). Throws
 * `UsageUnavailableError` when Pylon can't be asked.
 */
export abstract class EvaluationUsage {
  /** Each task's usage; a task without calls is left out. */
  abstract byTask(
    organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>>;

  /**
   * Each task's own calls, without its subtasks' (agent outcomes); a task
   * without calls is left out.
   */
  abstract ownByTask(
    organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>>;
}
