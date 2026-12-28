import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@kriterion/core';

import { caseFromBrief, mergeCases } from './cases-from-tasks.js';
import { SuiteVersionInvalidError } from './suite.errors.js';
import { SuiteVersionsService } from './suite-versions.service.js';
import { TaskBriefs } from './task-briefs.js';

/**
 * A suite version from tasks (../docs/skill-evolution.md, Suite from
 * tasks): each task's brief read from Hephaestus (before the version's
 * transaction), made a case or skipped with why, then created as any
 * version is (its `judge` checks pinned, `If-Match` on the suite).
 */
@Injectable()
export class SuitesFromTasks {
  constructor(
    private readonly versions: SuiteVersionsService,
    private readonly briefs: TaskBriefs,
  ) {}

  async create(
    organizationId: string,
    suiteId: string,
    dto: ApiTypes.SuiteVersionFromTasksRequest,
  ): Promise<ApiTypes.SuiteVersionFromTasksResponse> {
    const kept = dto.keepCases
      ? await this.versions.latestCases(organizationId, suiteId)
      : [];
    const exclude = new Set(dto.exclude ?? []);
    const added: ApiTypes.SuiteCase[] = [];
    const skipped: ApiTypes.SuiteCaseSkipped[] = [];
    for (const taskId of dto.taskIds) {
      if (exclude.has(taskId)) {
        skipped.push({ taskId, reason: 'excluded' });
        continue;
      }
      const brief = await this.briefs.brief(organizationId, taskId);
      if (!brief) {
        skipped.push({ taskId, reason: 'not_found' });
        continue;
      }
      const made = caseFromBrief(brief);
      if ('reason' in made) skipped.push({ taskId, reason: made.reason });
      else added.push(made.case);
    }
    if (added.length === 0) {
      throw new SuiteVersionInvalidError(
        skipped.map((item) => `Task ${item.taskId}: ${item.reason}`),
      );
    }
    const cases = mergeCases(kept, added, exclude);
    if (cases.length > 100) {
      throw new SuiteVersionInvalidError([
        `A suite version has at most 100 cases, not ${cases.length}.`,
      ]);
    }
    const version = await this.versions.create(organizationId, suiteId, {
      cases,
    });
    return {
      version,
      used: added.map((item) => ({
        taskId: item.sourceTaskId!,
        caseKey: item.key,
      })),
      skipped,
    };
  }
}
