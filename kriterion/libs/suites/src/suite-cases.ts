import type { ApiTypes } from '@kriterion/core';

type SuiteCase = ApiTypes.SuiteCase;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A `judge` check to pin, with where it is. */
export interface JudgeCheckRef {
  caseIndex: number;
  criterionIndex: number;
  evaluatorId: string;
  evaluatorVersionId: string | null;
}

/**
 * What Kriterion checks of a version's cases before keeping them (the rest
 * Hephaestus checks when it creates the tasks): case keys unique, criterion
 * keys unique within a case, no `manual` check (nobody reviews an
 * evaluation's tasks), and each `judge` check naming an evaluator (and
 * optionally a version) by UUID, with a threshold from 0 to 1. Returns the
 * problems, each a sentence, and the `judge` checks to pin.
 */
export function checkCases(cases: readonly SuiteCase[]): {
  problems: string[];
  judgeChecks: JudgeCheckRef[];
} {
  const problems: string[] = [];
  const judgeChecks: JudgeCheckRef[] = [];
  const caseKeys = new Set<string>();
  cases.forEach((suiteCase, caseIndex) => {
    if (caseKeys.has(suiteCase.key)) {
      problems.push(`Case key ${suiteCase.key} is used twice.`);
    }
    caseKeys.add(suiteCase.key);
    if (
      (suiteCase.repository || (suiteCase.inputFiles?.length ?? 0) > 0) &&
      !suiteCase.projectId
    ) {
      problems.push(
        `Case ${suiteCase.key}: a repository or input files belong to a project: name its projectId.`,
      );
    }
    const criterionKeys = new Set<string>();
    suiteCase.acceptanceCriteria.forEach((criterion, criterionIndex) => {
      const where = `Case ${suiteCase.key}, criterion ${criterion.key}`;
      if (criterionKeys.has(criterion.key)) {
        problems.push(`${where}: the key is used twice.`);
      }
      criterionKeys.add(criterion.key);
      const check = criterion.check as Record<string, unknown>;
      if (check.type === 'manual') {
        problems.push(
          `${where}: a manual check needs a person, and nobody reviews an evaluation's tasks.`,
        );
      }
      if (check.type !== 'judge') {
        return;
      }
      const { evaluatorId, evaluatorVersionId, threshold } = check;
      if (typeof evaluatorId !== 'string' || !UUID.test(evaluatorId)) {
        problems.push(`${where}: a judge check names its evaluatorId.`);
        return;
      }
      if (
        evaluatorVersionId !== undefined &&
        (typeof evaluatorVersionId !== 'string' ||
          !UUID.test(evaluatorVersionId))
      ) {
        problems.push(`${where}: evaluatorVersionId is a UUID.`);
        return;
      }
      if (
        threshold !== undefined &&
        (typeof threshold !== 'number' || threshold < 0 || threshold > 1)
      ) {
        problems.push(`${where}: threshold is a number from 0 to 1.`);
        return;
      }
      judgeChecks.push({
        caseIndex,
        criterionIndex,
        evaluatorId,
        evaluatorVersionId: evaluatorVersionId ?? null,
      });
    });
  });
  return { problems, judgeChecks };
}

/** The cases with each `judge` check's version set (from `checkCases`). */
export function withPinnedJudges(
  cases: readonly SuiteCase[],
  pins: ReadonlyArray<JudgeCheckRef & { pinned: string }>,
): SuiteCase[] {
  const copy = structuredClone(cases) as SuiteCase[];
  for (const pin of pins) {
    const criterion =
      copy[pin.caseIndex].acceptanceCriteria[pin.criterionIndex];
    criterion.check = { ...criterion.check, evaluatorVersionId: pin.pinned };
  }
  return copy;
}
