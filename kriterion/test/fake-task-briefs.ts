import type { HephaestusApi } from '@kriterion/core';
import { TaskBriefs, TaskBriefsUnavailableError } from '@kriterion/suites';

/**
 * Hephaestus's tasks' briefs without Hephaestus: `briefs` by task ID (a
 * task left out is another organization's or none); `unavailable` makes
 * it throw as Hephaestus not answering would.
 */
export class FakeTaskBriefs extends TaskBriefs {
  readonly briefs = new Map<string, HephaestusApi.TaskBriefResponse>();
  unavailable = false;

  /** A finished task's brief, with one `artifact` check. */
  finished(
    organizationId: string,
    taskId: string,
    extra: Partial<HephaestusApi.TaskBriefResponse> = {},
  ): void {
    this.briefs.set(taskId, {
      taskId,
      organizationId,
      projectId: organizationId,
      parentTaskId: null,
      status: 'succeeded',
      agentId: organizationId,
      taskTemplateId: null,
      title: `Task ${taskId}`,
      description: 'Fix the bug.',
      expectedOutcome: null,
      requirements: [],
      constraints: [],
      deliverables: [],
      acceptanceCriteria: [
        {
          key: 'answer',
          description: 'An answer',
          check: { type: 'artifact', primaryKind: 'text' },
          source: 'task',
        },
      ],
      replay: { repository: null, inputFiles: [] },
      needs: [],
      ...extra,
    } as HephaestusApi.TaskBriefResponse);
  }

  brief(
    organizationId: string,
    taskId: string,
  ): Promise<HephaestusApi.TaskBriefResponse | null> {
    if (this.unavailable) {
      return Promise.reject(new TaskBriefsUnavailableError('test'));
    }
    const brief = this.briefs.get(taskId);
    return Promise.resolve(
      brief && brief.organizationId === organizationId ? brief : null,
    );
  }
}
