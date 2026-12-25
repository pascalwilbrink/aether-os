/**
 * The vocabulary experiment's decision rule (`../../../episteme/CLAUDE.md`,
 * Concepts, Does it help agents), pure so it's tested and agreed before any
 * run: the same agent version in four arms (its `runtime.vocabulary`), each
 * evaluated by Kriterion on one suite version with repetitions.
 */

export const ARMS = ['none', 'tools', 'brief', 'glossary'] as const;
export type Arm = (typeof ARMS)[number];

/** One result of an arm's evaluation, as Kriterion lists it. */
export interface ArmResult {
  caseKey: string;
  repetition: number;
  status: string;
}

export interface ArmRun {
  arm: Arm;
  results: ArmResult[];
  costUsd: number | null;
}

/** Passing as Kriterion counts it: succeeded, or waiting only on approval. */
const passed = (status: string) =>
  status === 'succeeded' || status === 'awaiting_review';

export interface Rates {
  /** Over every repetition. */
  rate: number | null;
  /** Each repetition's own rate, for the spread. */
  perRepetition: number[];
  /** The standard deviation of those (0 with one repetition). */
  spread: number;
}

/** A set of results' pass rate, per repetition and overall. Rejected and cancelled ones count as failures. */
export function rates(results: readonly ArmResult[]): Rates {
  if (results.length === 0) return { rate: null, perRepetition: [], spread: 0 };
  const byRepetition = new Map<number, ArmResult[]>();
  for (const result of results) {
    byRepetition.set(result.repetition, [
      ...(byRepetition.get(result.repetition) ?? []),
      result,
    ]);
  }
  const perRepetition = [...byRepetition.keys()]
    .sort((a, b) => a - b)
    .map((repetition) => {
      const list = byRepetition.get(repetition)!;
      return list.filter((r) => passed(r.status)).length / list.length;
    });
  const mean =
    perRepetition.reduce((sum, rate) => sum + rate, 0) / perRepetition.length;
  const spread =
    perRepetition.length < 2
      ? 0
      : Math.sqrt(
          perRepetition.reduce((sum, rate) => sum + (rate - mean) ** 2, 0) /
            (perRepetition.length - 1),
        );
  return {
    rate: results.filter((r) => passed(r.status)).length / results.length,
    perRepetition,
    spread,
  };
}

export interface ArmReport {
  arm: Arm;
  vocabulary: Rates;
  control: Rates;
  costUsd: number | null;
  costPerResult: number | null;
  /** The arm's lift on the vocabulary cases over `none`. */
  lift: number | null;
  /** The margin the lift has to clear: the larger run-to-run spread, at least `minMargin`. */
  margin: number;
  kept: boolean;
  why: string;
}

export interface Decision {
  arms: ArmReport[];
  /** The cheapest kept arm, else `none` (the tools aren't worth it). */
  recommended: Arm;
}

/**
 * The rule:
 * - `none` is the baseline;
 * - another arm is kept only if its vocabulary pass rate beats the
 *   baseline's by more than the larger of the two runs' spreads (and at
 *   least `minMargin`), and its control pass rate isn't lower than the
 *   baseline's by more than that margin;
 * - `glossary` costs tokens on every call, so it's kept only if it also
 *   beats `tools` on the vocabulary cases by more than their margin;
 * - the recommendation is the kept arm with the lowest cost per result
 *   (`tools` before `brief` before `glossary` when costs are unknown).
 */
export function decide(
  runs: readonly ArmRun[],
  {
    isVocabularyCase,
    minMargin = 0.05,
  }: {
    isVocabularyCase: (caseKey: string) => boolean;
    minMargin?: number;
  },
): Decision {
  const reportOf = (run: ArmRun) => {
    const vocabulary = rates(
      run.results.filter((r) => isVocabularyCase(r.caseKey)),
    );
    const control = rates(
      run.results.filter((r) => !isVocabularyCase(r.caseKey)),
    );
    return {
      arm: run.arm,
      vocabulary,
      control,
      costUsd: run.costUsd,
      costPerResult:
        run.costUsd === null || run.results.length === 0
          ? null
          : run.costUsd / run.results.length,
    };
  };
  const reports = new Map(runs.map((run) => [run.arm, reportOf(run)]));
  const baseline = reports.get('none');
  if (!baseline)
    throw new Error('The experiment needs the `none` arm as its baseline.');
  if (baseline.vocabulary.rate === null) {
    throw new Error('The suite has no vocabulary cases: nothing to decide.');
  }
  const marginOf = (a: Rates, b: Rates) =>
    Math.max(a.spread, b.spread, minMargin);
  const arms: ArmReport[] = ARMS.filter((arm) => reports.has(arm)).map(
    (arm) => {
      const report = reports.get(arm)!;
      if (arm === 'none') {
        return {
          ...report,
          lift: 0,
          margin: 0,
          kept: true,
          why: 'The baseline.',
        };
      }
      const margin = marginOf(report.vocabulary, baseline.vocabulary);
      const lift =
        report.vocabulary.rate === null
          ? null
          : report.vocabulary.rate - baseline.vocabulary.rate!;
      const percent = (n: number) => `${Math.round(n * 100)} points`;
      if (lift === null || lift <= margin) {
        return {
          ...report,
          lift,
          margin,
          kept: false,
          why: `Its lift on the vocabulary cases (${percent(lift ?? 0)}) doesn't clear the margin (${percent(margin)}).`,
        };
      }
      if (
        report.control.rate !== null &&
        baseline.control.rate !== null &&
        baseline.control.rate - report.control.rate >
          marginOf(report.control, baseline.control)
      ) {
        return {
          ...report,
          lift,
          margin,
          kept: false,
          why: 'It makes the control cases worse.',
        };
      }
      if (arm === 'glossary') {
        const tools = reports.get('tools');
        if (tools?.vocabulary.rate != null) {
          const over = report.vocabulary.rate! - tools.vocabulary.rate;
          const toolsMargin = marginOf(report.vocabulary, tools.vocabulary);
          if (over <= toolsMargin) {
            return {
              ...report,
              lift,
              margin,
              kept: false,
              why: `It doesn't beat the tools by more than ${percent(toolsMargin)}, so it isn't worth its tokens.`,
            };
          }
        }
      }
      return {
        ...report,
        lift,
        margin,
        kept: true,
        why: `It lifts the vocabulary cases by ${percent(lift)}.`,
      };
    },
  );
  const kept = arms.filter((report) => report.kept && report.arm !== 'none');
  const order = (arm: Arm) => ARMS.indexOf(arm);
  kept.sort((a, b) =>
    a.costPerResult !== null &&
    b.costPerResult !== null &&
    a.costPerResult !== b.costPerResult
      ? a.costPerResult - b.costPerResult
      : order(a.arm) - order(b.arm),
  );
  return { arms, recommended: kept[0]?.arm ?? 'none' };
}
