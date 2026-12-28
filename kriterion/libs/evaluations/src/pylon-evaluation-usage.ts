import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  createPylonHttpClient,
  fetchFailure,
  PylonApi,
  ServiceTokens,
} from '@kriterion/core';

import { UsageUnavailableError } from './evaluation.errors.js';
import { EvaluationUsage, type TaskUsage } from './evaluation-usage.js';

export const PYLON_USAGE_OPTIONS = Symbol('PYLON_USAGE_OPTIONS');

export interface PylonUsageOptions {
  baseUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

/** Pylon takes at most this many task trees per request. */
const BATCH = 100;

/**
 * `EvaluationUsage` from Pylon's `GET …/usage?groupBy=task_tree` (and `groupBy=task` for a task's own calls) with
 * Kriterion's own token (`platform:read`, which Pylon's usage takes from
 * platform services), the generated client. A refused token is renewed
 * once; anything but a 2xx is `UsageUnavailableError`.
 */
@Injectable()
export class PylonEvaluationUsage extends EvaluationUsage {
  private readonly logger = new Logger(PylonEvaluationUsage.name);
  private readonly client: ReturnType<typeof createPylonHttpClient>;

  constructor(
    @Inject(PYLON_USAGE_OPTIONS) options: PylonUsageOptions,
    private readonly tokens: ServiceTokens,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createPylonHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  byTask(
    organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>> {
    return this.collect(taskIds, (batch) =>
      this.fetch(organizationId, { taskTreeId: batch, groupBy: 'task_tree' }),
    );
  }

  ownByTask(
    organizationId: string,
    taskIds: readonly string[],
  ): Promise<Map<string, TaskUsage>> {
    return this.collect(taskIds, (batch) =>
      this.fetch(organizationId, { taskId: batch, groupBy: 'task' }),
    );
  }

  private async collect(
    taskIds: readonly string[],
    fetchBatch: (batch: string[]) => Promise<PylonApi.UsageItem[]>,
  ): Promise<Map<string, TaskUsage>> {
    const usage = new Map<string, TaskUsage>();
    for (let start = 0; start < taskIds.length; start += BATCH) {
      const batch = taskIds.slice(start, start + BATCH);
      for (const item of await fetchBatch(batch)) {
        if (item.group === null) continue;
        usage.set(item.group, {
          modelCalls: item.modelCalls,
          inputTokens: item.inputTokens,
          outputTokens: item.outputTokens,
          costUsd: item.costUsd,
        });
      }
    }
    return usage;
  }

  private async fetch(
    organizationId: string,
    query: {
      taskTreeId?: string[];
      taskId?: string[];
      groupBy: 'task_tree' | 'task';
    },
  ): Promise<PylonApi.UsageItem[]> {
    let refreshed = false;
    for (;;) {
      let answer: Awaited<ReturnType<typeof PylonApi.getUsage>>;
      try {
        answer = await PylonApi.getUsage({
          client: this.client,
          path: { organizationId },
          query,
        });
      } catch (error) {
        throw this.unavailable(fetchFailure(error));
      }
      const { data, error, response } = answer;
      if (!response) {
        throw this.unavailable(fetchFailure(error));
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      if (!response.ok || !data) {
        throw this.unavailable(`HTTP ${response.status}`);
      }
      return data.items;
    }
  }

  private unavailable(reason: string): UsageUnavailableError {
    this.logger.warn(`Pylon's usage couldn't be read: ${reason}`);
    return new UsageUnavailableError(reason);
  }
}
