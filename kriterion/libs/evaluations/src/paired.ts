import type { ApiTypes } from '@kriterion/core';

import type { ResultFacts } from './summary.js';

/** What pairing reads of a result: its facts and which case it ran. */
export interface PairedResult extends ResultFacts {
  caseKey: string;
  ordinal: number;
}

type Side = ApiTypes.ComparisonSide;
type Case = ApiTypes.ComparisonCase;
type Verdict = ApiTypes.ComparisonVerdict;

/** Fewer cases than this can't make a two-sided sign test reach 5%. */
export const MIN_CASES = 6;
const ALPHA = 0.05;

const RAN: ReadonlySet<ResultFacts['status']> = new Set([
  'succeeded',
  'failed',
  'awaiting_review',
]);
const PASSED: ReadonlySet<ResultFacts['status']> = new Set([
  'succeeded',
  'awaiting_review',
]);

const mean = (values: readonly number[]): number | null =>
  values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * One side of a case over its repetitions: only results that ran to an end
 * (succeeded, failed, awaiting review) count; rejected and cancelled ones
 * say nothing about the agent.
 */
export function side(results: readonly ResultFacts[]): Side {
  const ran = results.filter((result) => RAN.has(result.status));
  const verified = ran.filter((result) => result.rounds > 0);
  return {
    results: results.length,
    finished: ran.length,
    passed: ran.filter((result) => PASSED.has(result.status)).length,
    verified: verified.length,
    firstRoundPassed: verified.filter((result) => result.firstRoundPassed)
      .length,
    meanRounds: mean(verified.map((result) => result.rounds)),
    meanJudgeScore: mean(
      ran
        .map((result) => result.judgeScore)
        .filter((score): score is number => score !== null),
    ),
  };
}

/** The two evaluations' results side by side per case, in the suite's order. */
export function pairCases(
  baseline: readonly PairedResult[],
  candidate: readonly PairedResult[],
): Case[] {
  const order = new Map<string, number>();
  for (const result of [...baseline, ...candidate]) {
    const known = order.get(result.caseKey);
    if (known === undefined || result.ordinal < known) {
      order.set(result.caseKey, result.ordinal);
    }
  }
  const of = (results: readonly PairedResult[], caseKey: string) =>
    side(results.filter((result) => result.caseKey === caseKey));
  return [...order.entries()]
    .sort(([, a], [, b]) => a - b)
    .map(([caseKey]) => {
      const b = of(baseline, caseKey);
      const c = of(candidate, caseKey);
      return { caseKey, baseline: b, candidate: c, passWinner: winner(b, c) };
    });
}

function winner(b: Side, c: Side): Case['passWinner'] {
  if (b.finished === 0 || c.finished === 0) return null;
  const difference = c.passed / c.finished - b.passed / b.finished;
  return difference > 0 ? 'candidate' : difference < 0 ? 'baseline' : 'tie';
}

/**
 * The exact two-sided sign test: the probability, with no difference
 * between the sides, of a split at least this uneven among the cases that
 * differ (ties left out). 1 when none differ.
 */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  const k = Math.min(wins, losses);
  let tail = 0;
  let binomial = 1; // C(n, 0)
  for (let i = 0; i <= k; i++) {
    tail += binomial;
    binomial = (binomial * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}

/** Student's t two-sided 95% critical values by degrees of freedom. */
const T95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201,
  2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074,
  2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

export function t95(df: number): number {
  if (df <= 30) return T95[df - 1];
  if (df <= 40) return 2.021;
  if (df <= 60) return 2.0;
  if (df <= 120) return 1.98;
  return 1.96;
}

/** A rate compared per case by the sign test. */
function pairedRate(
  cases: readonly Case[],
  counts: (side: Side) => { hits: number; of: number },
): ApiTypes.PairedRate {
  let wins = 0;
  let losses = 0;
  let ties = 0;
  const totals = { b: { hits: 0, of: 0 }, c: { hits: 0, of: 0 } };
  for (const each of cases) {
    const b = counts(each.baseline);
    const c = counts(each.candidate);
    if (b.of === 0 || c.of === 0) continue;
    totals.b.hits += b.hits;
    totals.b.of += b.of;
    totals.c.hits += c.hits;
    totals.c.of += c.of;
    const difference = c.hits / c.of - b.hits / b.of;
    if (difference > 0) wins++;
    else if (difference < 0) losses++;
    else ties++;
  }
  const counted = wins + losses + ties;
  const pValue = counted === 0 ? null : signTest(wins, losses);
  let verdict: Verdict = 'too_few';
  if (counted >= MIN_CASES && pValue !== null) {
    verdict =
      pValue >= ALPHA
        ? 'no_clear_difference'
        : wins > losses
          ? 'better'
          : 'worse';
  }
  return {
    verdict,
    cases: counted,
    baseline: totals.b.of === 0 ? null : totals.b.hits / totals.b.of,
    candidate: totals.c.of === 0 ? null : totals.c.hits / totals.c.of,
    candidateWins: wins,
    baselineWins: losses,
    ties,
    pValue,
  };
}

/** A mean compared per case: the mean difference and its 95% interval. */
function pairedMean(
  cases: readonly Case[],
  value: (side: Side) => number | null,
  higherIsBetter: boolean,
): ApiTypes.PairedMean {
  const pairs: [number, number][] = [];
  for (const each of cases) {
    const b = value(each.baseline);
    const c = value(each.candidate);
    if (b !== null && c !== null) pairs.push([b, c]);
  }
  const n = pairs.length;
  const differences = pairs.map(([b, c]) => c - b);
  const difference = mean(differences);
  let low: number | null = null;
  let high: number | null = null;
  if (difference !== null && n >= 2) {
    const variance =
      differences.reduce((sum, d) => sum + (d - difference) ** 2, 0) / (n - 1);
    const margin = t95(n - 1) * Math.sqrt(variance / n);
    low = difference - margin;
    high = difference + margin;
  }
  let verdict: Verdict = 'too_few';
  if (n >= MIN_CASES && low !== null && high !== null) {
    const above = low > 0;
    const below = high < 0;
    verdict =
      !above && !below
        ? 'no_clear_difference'
        : above === higherIsBetter
          ? 'better'
          : 'worse';
  }
  return {
    verdict,
    cases: n,
    baseline: mean(pairs.map(([b]) => b)),
    candidate: mean(pairs.map(([, c]) => c)),
    difference,
    low,
    high,
  };
}

/** The candidate against the baseline on every measure. */
export function verdicts(cases: readonly Case[]): ApiTypes.ComparisonVerdicts {
  return {
    cases: cases.filter(
      (each) => each.baseline.finished > 0 && each.candidate.finished > 0,
    ).length,
    passRate: pairedRate(cases, (s) => ({ hits: s.passed, of: s.finished })),
    firstRoundPassRate: pairedRate(cases, (s) => ({
      hits: s.firstRoundPassed,
      of: s.verified,
    })),
    meanJudgeScore: pairedMean(cases, (s) => s.meanJudgeScore, true),
    meanRounds: pairedMean(cases, (s) => s.meanRounds, false),
  };
}
