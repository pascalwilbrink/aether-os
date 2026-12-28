import type { ApiTypes } from '@agora/core';

type Comparison = Pick<
  ApiTypes.SkillCandidateComparison,
  'role' | 'status' | 'verdicts'
>;

/** Where a revision's comparisons left it, once they've all ended. */
export interface Settled {
  status: 'ready' | 'below_bar';
  complete: boolean;
  meetsBar: boolean | null;
}

/** Whether every comparison has ended (completed, cancelled or refused). */
export function allEnded(comparisons: readonly Comparison[]): boolean {
  return comparisons.every(
    (comparison) =>
      comparison.status !== 'requested' && comparison.status !== 'running',
  );
}

/**
 * The bar (../../../../docs/skill-evolution.md, The bar): with every
 * comparison completed, no measure `worse` on any of them, and with
 * `improvement` the target suite `better` on the pass rate or the
 * first-round pass rate. A revision whose comparisons didn't all complete
 * is `ready` but incomplete: a person decides, acknowledging it. Pure.
 */
export function settle(
  comparisons: readonly Comparison[],
  bar: ApiTypes.SkillEvolutionBar,
): Settled {
  const complete =
    comparisons.length > 0 &&
    comparisons.every(
      (comparison) => comparison.status === 'completed' && comparison.verdicts,
    );
  if (!complete) {
    return { status: 'ready', complete: false, meetsBar: null };
  }
  const verdicts = comparisons.map((comparison) => comparison.verdicts!);
  const noWorse = verdicts.every(
    (verdict) =>
      verdict.passRate !== 'worse' &&
      verdict.firstRoundPassRate !== 'worse' &&
      verdict.meanJudgeScore !== 'worse' &&
      verdict.meanRounds !== 'worse',
  );
  const improves = comparisons.some(
    (comparison) =>
      comparison.role === 'target' &&
      (comparison.verdicts!.passRate === 'better' ||
        comparison.verdicts!.firstRoundPassRate === 'better'),
  );
  const meetsBar = noWorse && (bar === 'no_regression' || improves);
  return { status: meetsBar ? 'ready' : 'below_bar', complete: true, meetsBar };
}

/**
 * A cost limit split between `parts` comparisons, to the millionth of a
 * dollar, rounded down (Kriterion's `maxCostUsd`); null for no limit.
 */
export function splitUsd(total: string | null, parts: number): string | null {
  if (total === null || parts < 1) return null;
  const [whole, fraction = ''] = total.split('.');
  const micros =
    BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0').slice(0, 6));
  const share = micros / BigInt(parts);
  const cents = (share % 1_000_000n)
    .toString()
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${share / 1_000_000n}${cents ? `.${cents}` : ''}`;
}
