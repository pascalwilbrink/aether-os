/**
 * The Agent quality page: every active agent with its latest version's
 * success rate, against the version before, and its weekly trend; what
 * changed most first (Kriterion's outcomes, docs/outcomes.md). Tested
 * (`agent-quality.test.ts`).
 */

type Verdict = "better" | "worse" | "no_clear_difference" | "too_few";

interface RateLike {
  count: number;
  value: number | null;
}

interface ComparedLike {
  agentVersionId: string;
  measures: { outcomes: number; successRate: RateLike };
}

/** A measure Kriterion announces a regression on. */
export type RegressionMeasure = "successRate" | "firstRoundPassRate";

interface ComparisonLike {
  version: ComparedLike;
  against: ComparedLike | null;
  verdicts: { measure: string; verdict: Verdict }[];
  /** The regressions Kriterion detected for `version` (`agent-version.regression-detected`). */
  regressions?: { measure: RegressionMeasure }[];
}

interface WeekLike {
  key: string | null;
  measures: { outcomes: number; successRate: RateLike };
}

export interface QualityRow {
  agentId: string;
  name: string;
  /** The latest version with outcomes, by number (null when Agora doesn't say). */
  version: number | null;
  against: number | null;
  successRate: RateLike | null;
  againstSuccessRate: RateLike | null;
  /** Its success rate's verdict against the version before; null with nothing to compare. */
  verdict: Verdict | null;
  /** The change in success rate, in points of 0 to 1 (null when either is unknown). */
  change: number | null;
  /** The success rate per week, oldest first (null for a week without outcomes). */
  trend: (number | null)[];
  outcomes: number;
  /**
   * The measures the latest version regressed on, as Kriterion announced
   * them, while no newer version has been published; empty otherwise.
   */
  regressions: RegressionMeasure[];
}

/** Weeks as `weeks`, filled from the groups. */
export function successTrend(
  weeks: readonly string[],
  groups: readonly WeekLike[],
) {
  const byWeek = new Map(
    groups.map((group) => [group.key, group.measures.successRate.value]),
  );
  return weeks.map((week) => byWeek.get(week) ?? null);
}

/**
 * One agent's row; its comparison is null when it has no outcomes.
 * `latestPublished` is the highest version number Agora has published
 * (deprecated ones count): a regression is followed once it's newer than
 * the regressed version.
 */
export function qualityRow(
  agent: { id: string; name: string },
  comparison: ComparisonLike | null,
  versionNumbers: ReadonlyMap<string, number>,
  trend: (number | null)[],
  latestPublished: number | null = null,
): QualityRow {
  const version = comparison?.version ?? null;
  const number = version
    ? (versionNumbers.get(version.agentVersionId) ?? null)
    : null;
  const followed =
    number !== null && latestPublished !== null && latestPublished > number;
  const against = comparison?.against ?? null;
  const rate = version?.measures.successRate ?? null;
  const againstRate = against?.measures.successRate ?? null;
  return {
    agentId: agent.id,
    name: agent.name,
    version: number,
    against: against
      ? (versionNumbers.get(against.agentVersionId) ?? null)
      : null,
    successRate: rate,
    againstSuccessRate: againstRate,
    verdict: against
      ? (comparison?.verdicts.find((entry) => entry.measure === "successRate")
          ?.verdict ?? null)
      : null,
    change:
      rate?.value != null && againstRate?.value != null
        ? rate.value - againstRate.value
        : null,
    trend,
    outcomes: version?.measures.outcomes ?? 0,
    regressions: followed
      ? []
      : [
          ...new Set(
            (comparison?.regressions ?? []).map((entry) => entry.measure),
          ),
        ],
  };
}

const VERDICT_ORDER: Record<Verdict, number> = {
  worse: 0,
  better: 1,
  no_clear_difference: 2,
  too_few: 3,
};

/**
 * Regressions not yet followed by a new version first, then worse
 * versions, then better ones, then the rest; within each, the largest
 * change first; agents without outcomes last, by name.
 */
export function sortQuality(rows: readonly QualityRow[]): QualityRow[] {
  const rank = (row: QualityRow) =>
    row.regressions.length > 0
      ? -1
      : row.verdict
        ? VERDICT_ORDER[row.verdict]
        : row.outcomes > 0
          ? 4
          : 5;
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

/** What a verdict on the success rate reads as. */
export const verdictLabel: Record<Verdict, string> = {
  better: "Better than the version before",
  worse: "Worse than the version before",
  no_clear_difference: "No clear difference",
  too_few: "Too few tasks to tell",
};

/** What a regression's measure reads as. */
export const regressionLabel: Record<RegressionMeasure, string> = {
  successRate: "Regressed: succeeds less often",
  firstRoundPassRate: "Regressed: passes its checks first time less often",
};

/** A change in points: "+12 pts", "−3 pts". */
export function points(change: number | null): string {
  if (change === null) return "—";
  const value = Math.round(change * 100);
  return `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value)} pts`;
}

const DAY = 86_400_000;

/** The Mondays (UTC) of the last `count` weeks, oldest first, as Kriterion keys them. */
export function lastWeeks(now: Date, count = 12): string[] {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: count }, (_, index) =>
    new Date(monday - (count - 1 - index) * 7 * DAY).toISOString().slice(0, 10),
  );
}
