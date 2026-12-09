import type { ApiTypes } from '@kriterion/core';

type Status = ApiTypes.EvaluationResultStatus;

/** What a summary counts of a result. */
export interface ResultFacts {
  status: Status;
  rounds: number;
  firstRoundPassed: boolean | null;
  judgeScore: number | null;
}

const FINAL: ReadonlySet<Status> = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'rejected',
  'awaiting_review',
]);

/** Whether Hephaestus has said its last about the result's task. */
export function isFinal(status: Status): boolean {
  return FINAL.has(status);
}

const mean = (values: readonly number[]): number | null =>
  values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * An evaluation's summary from its results (`EvaluationSummary`): counts,
 * and rates over what they can be measured on (null when nothing can):
 * passing (succeeded or awaiting review) over every result, the first
 * verification round passing over results verified at least once, rounds
 * per verified result, and the mean judge score of results that have one.
 */
export function summarize(
  results: readonly ResultFacts[],
): ApiTypes.EvaluationSummary {
  const count = (status: Status) =>
    results.filter((result) => result.status === status).length;
  const succeeded = count('succeeded');
  const awaitingReview = count('awaiting_review');
  const verified = results.filter((result) => result.rounds > 0);
  return {
    results: results.length,
    succeeded,
    failed: count('failed'),
    cancelled: count('cancelled'),
    rejected: count('rejected'),
    awaitingReview,
    passRate:
      results.length === 0
        ? null
        : (succeeded + awaitingReview) / results.length,
    firstRoundPassRate:
      verified.length === 0
        ? null
        : verified.filter((result) => result.firstRoundPassed).length /
          verified.length,
    meanRounds: mean(verified.map((result) => result.rounds)),
    meanJudgeScore: mean(
      results
        .map((result) => result.judgeScore)
        .filter((score): score is number => score !== null),
    ),
  };
}
