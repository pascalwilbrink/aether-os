import type { ApiTypes, HephaestusApi } from '@kriterion/core';

/** Why a task gave no case (`SuiteCaseSkipped.reason`). */
export type SkipReason = ApiTypes.SuiteCaseSkipped['reason'];

const FINISHED = new Set(['succeeded', 'failed', 'cancelled']);

/** A case's key for the task it was made from. */
export const caseKeyFor = (taskId: string) => `task-${taskId}`;

/**
 * A suite case from a finished task's brief (../docs/skill-evolution.md,
 * Suite from tasks), or why it can't be one: still running, or it needed
 * what a case can't carry (the first of `needs`; its repository at the
 * commit it started from and its input files are carried, `replay`), or
 * nothing is left to
 * check once `manual` checks (nobody reviews an evaluation's tasks) and the
 * criteria a deliverable implies (Hephaestus adds them again) are left out.
 */
export function caseFromBrief(
  brief: HephaestusApi.TaskBriefResponse,
): { case: ApiTypes.SuiteCase } | { reason: SkipReason } {
  if (!FINISHED.has(brief.status)) return { reason: 'unfinished' };
  if (brief.needs.length > 0) return { reason: brief.needs[0] };
  const criteria = brief.acceptanceCriteria
    .filter(
      (criterion) =>
        criterion.source !== 'deliverable' && criterion.check.type !== 'manual',
    )
    .map(({ key, description, requirementKey, check }) => ({
      key,
      description,
      ...(requirementKey ? { requirementKey } : {}),
      check: check as Record<string, unknown>,
    }));
  if (criteria.length === 0) return { reason: 'no_criteria' };
  return {
    case: {
      key: caseKeyFor(brief.taskId),
      title: brief.title,
      description: brief.description,
      ...(brief.expectedOutcome
        ? { expectedOutcome: brief.expectedOutcome }
        : {}),
      requirements: brief.requirements,
      constraints: brief.constraints,
      deliverables: brief.deliverables as Record<string, unknown>[],
      acceptanceCriteria: criteria,
      sourceTaskId: brief.taskId,
      // A replay of the task: its repository at the commit it started from,
      // and its input files, in its project.
      ...(brief.replay.repository || brief.replay.inputFiles.length > 0
        ? {
            projectId: brief.projectId,
            ...(brief.replay.repository?.baseCommit
              ? {
                  repository: {
                    linkId: brief.replay.repository.linkId,
                    baseCommit: brief.replay.repository.baseCommit,
                  },
                }
              : {}),
            ...(brief.replay.inputFiles.length > 0
              ? { inputFiles: brief.replay.inputFiles }
              : {}),
          }
        : {}),
    },
  };
}

/**
 * The new version's cases: the kept ones (without excluded tasks' or those
 * made from a task again), then the new ones in the order asked.
 */
export function mergeCases(
  kept: readonly ApiTypes.SuiteCase[],
  added: readonly ApiTypes.SuiteCase[],
  exclude: ReadonlySet<string>,
): ApiTypes.SuiteCase[] {
  const again = new Set(added.map((item) => item.sourceTaskId));
  return [
    ...kept.filter(
      (item) =>
        !item.sourceTaskId ||
        (!exclude.has(item.sourceTaskId) && !again.has(item.sourceTaskId)),
    ),
    ...added,
  ];
}
