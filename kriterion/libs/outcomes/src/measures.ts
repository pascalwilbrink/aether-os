import type { ApiTypes } from '@kriterion/core';

export type Rate = ApiTypes.Rate;
export type OutcomeMeasures = ApiTypes.OutcomeMeasures;
export type Verdict =
  ApiTypes.VersionComparisonResponse['verdicts'][number]['verdict'];
export type MeasureName = ApiTypes.OutcomeMeasure;

/** z for a two-sided 95% interval. */
const Z = 1.959963984540054;

/** Fewer outcomes than this on either side is too few to tell (docs/outcomes.md). */
export const MIN_COMPARABLE = 20;

/**
 * A proportion with its 95% Wilson score interval: honest for small counts
 * and for rates near 0 or 1, where the normal approximation isn't.
 */
export function rate(hits: number, count: number): Rate {
  if (count <= 0)
    return { hits: 0, count: 0, value: null, low: null, high: null };
  const p = hits / count;
  const z2 = Z * Z;
  const denominator = 1 + z2 / count;
  const centre = (p + z2 / (2 * count)) / denominator;
  const margin =
    (Z * Math.sqrt((p * (1 - p)) / count + z2 / (4 * count * count))) /
    denominator;
  return {
    hits,
    count,
    value: p,
    low: Math.max(0, centre - margin),
    high: Math.min(1, centre + margin),
  };
}

/**
 * One version's rate against another's: better or worse only when the
 * intervals don't overlap and both have enough outcomes. For rates where
 * lower is better (rejections), the verdict is turned around.
 */
export function verdict(a: Rate, b: Rate, lowerIsBetter = false): Verdict {
  if (a.count < MIN_COMPARABLE || b.count < MIN_COMPARABLE) return 'too_few';
  if (a.low === null || a.high === null || b.low === null || b.high === null) {
    return 'too_few';
  }
  const higher = a.low > b.high;
  const lower = a.high < b.low;
  if (!higher && !lower) return 'no_clear_difference';
  return higher !== lowerIsBetter ? 'better' : 'worse';
}

export const COMPARED_MEASURES: readonly {
  measure: MeasureName;
  lowerIsBetter: boolean;
}[] = [
  { measure: 'successRate', lowerIsBetter: false },
  { measure: 'firstRoundPassRate', lowerIsBetter: false },
  { measure: 'acceptedAsDelivered', lowerIsBetter: false },
  { measure: 'rejectionRate', lowerIsBetter: true },
  { measure: 'mergedRate', lowerIsBetter: false },
  { measure: 'ratedGood', lowerIsBetter: false },
];

/** The verdict on every compared measure. */
export function verdicts(
  version: OutcomeMeasures,
  against: OutcomeMeasures,
): ApiTypes.VersionComparisonResponse['verdicts'] {
  return COMPARED_MEASURES.map(({ measure, lowerIsBetter }) => ({
    measure,
    verdict: verdict(version[measure], against[measure], lowerIsBetter),
  }));
}

/** One group's aggregate row, as SQL returns it (counts may be strings). */
export interface MeasureRow {
  outcomes: number | string;
  succeeded: number | string;
  failed: number | string;
  cancelled: number | string;
  infrastructure: number | string;
  unchecked: number | string;
  success_hits: number | string;
  success_count: number | string;
  first_round_hits: number | string;
  first_round_count: number | string;
  accepted_hits: number | string;
  rejected_hits: number | string;
  reviewed: number | string;
  merged_hits: number | string;
  merged_count: number | string;
  good: number | string;
  rated: number | string;
  mean_judge_score: number | string | null;
  mean_rounds: number | string | null;
  median_duration: number | string | null;
  costed?: number | string;
  costed_succeeded?: number | string;
  cost_usd?: string | null;
}

const n = (value: number | string | null | undefined): number =>
  value === null || value === undefined ? 0 : Number(value);
const orNull = (value: number | string | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value);

/** A total (dollars, a decimal string) over the successes, to the millionth; null without one. */
export function perSuccess(
  total: string | null | undefined,
  succeeded: number,
): string | null {
  if (total === null || total === undefined || succeeded === 0) return null;
  const [whole, fraction = ''] = total.split('.');
  const micros =
    BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0').slice(0, 6));
  const each = (micros + BigInt(succeeded) / 2n) / BigInt(succeeded);
  const digits = each.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`;
}

export function measuresOf(
  row: MeasureRow,
  failures: { reason: string; count: number }[],
): OutcomeMeasures {
  return {
    outcomes: n(row.outcomes),
    succeeded: n(row.succeeded),
    failed: n(row.failed),
    cancelled: n(row.cancelled),
    infrastructureFailures: n(row.infrastructure),
    unchecked: n(row.unchecked),
    successRate: rate(n(row.success_hits), n(row.success_count)),
    firstRoundPassRate: rate(n(row.first_round_hits), n(row.first_round_count)),
    acceptedAsDelivered: rate(n(row.accepted_hits), n(row.reviewed)),
    rejectionRate: rate(n(row.rejected_hits), n(row.reviewed)),
    mergedRate: rate(n(row.merged_hits), n(row.merged_count)),
    ratedGood: rate(n(row.good), n(row.rated)),
    meanJudgeScore: orNull(row.mean_judge_score),
    meanVerificationRounds: orNull(row.mean_rounds),
    medianDurationSeconds: orNull(row.median_duration),
    costedOutcomes: n(row.costed),
    costUsd: row.cost_usd ?? null,
    costPerSucceededTaskUsd: perSuccess(row.cost_usd, n(row.costed_succeeded)),
    failuresByReason: failures,
  };
}

export const EMPTY_ROW: MeasureRow = {
  outcomes: 0,
  succeeded: 0,
  failed: 0,
  cancelled: 0,
  infrastructure: 0,
  unchecked: 0,
  success_hits: 0,
  success_count: 0,
  first_round_hits: 0,
  first_round_count: 0,
  accepted_hits: 0,
  rejected_hits: 0,
  reviewed: 0,
  merged_hits: 0,
  merged_count: 0,
  good: 0,
  rated: 0,
  mean_judge_score: null,
  mean_rounds: null,
  median_duration: null,
};
