import type { components } from "./api/generated/kriterion-api";

type Schemas = components["schemas"];
export type Rate = Schemas["Rate"];
export type OutcomeMeasure = Schemas["OutcomeMeasure"];
export type OutcomeMeasures = Schemas["OutcomeMeasures"];
type OutcomeGroup = Schemas["OutcomeGroup"];
type Verdict =
  Schemas["VersionComparisonResponse"]["verdicts"][number]["verdict"];

/** How many weeks the trend shows. */
export const TREND_WEEKS = 12;

/** Fewer outcomes than this tell little (Kriterion's own threshold for a verdict). */
export const MIN_OUTCOMES = 20;

const DAY = 86_400_000;

/** The Monday (UTC) of a date's ISO week, as Kriterion keys its weeks: `YYYY-MM-DD`. */
export function weekOf(date: Date): string {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * DAY).toISOString().slice(0, 10);
}

/** The last `count` weeks up to `now`'s, oldest first. */
export function lastWeeks(now: Date, count = TREND_WEEKS): string[] {
  const current = new Date(`${weekOf(now)}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, index) =>
    new Date(current - (count - 1 - index) * 7 * DAY)
      .toISOString()
      .slice(0, 10),
  );
}

/** A measure per week (null for a week without outcomes), and each week's count. */
export function weeklyTrend(
  weeks: readonly string[],
  groups: readonly OutcomeGroup[],
  measures: readonly OutcomeMeasure[],
): { counts: number[]; values: Record<string, (number | null)[]> } {
  const byWeek = new Map(groups.map((group) => [group.key, group.measures]));
  return {
    counts: weeks.map((week) => byWeek.get(week)?.outcomes ?? 0),
    values: Object.fromEntries(
      measures.map((measure) => [
        measure,
        weeks.map((week) => byWeek.get(week)?.[measure].value ?? null),
      ]),
    ),
  };
}

/** Where each version was published on the trend, by its week's index. */
export function publishMarkers(
  weeks: readonly string[],
  versions: readonly { version: number; publishedAt?: string | null }[],
): { index: number; label: string }[] {
  const markers: { index: number; label: string }[] = [];
  for (const version of versions) {
    if (!version.publishedAt) continue;
    const index = weeks.indexOf(weekOf(new Date(version.publishedAt)));
    if (index >= 0) markers.push({ index, label: `v${version.version}` });
  }
  return markers.sort((a, b) => a.index - b.index);
}

/** A rate as a whole percentage ("–" when nothing was counted). */
export const percent = (rate: Pick<Rate, "value"> | null | undefined) =>
  rate?.value === null || rate?.value === undefined
    ? "–"
    : `${Math.round(rate.value * 100)}%`;

/** A rate with its count and interval: "84% (n = 112, 76–90%)". */
export function rateWithInterval(rate: Rate): string {
  if (rate.value === null) return "no outcomes";
  const range =
    rate.low !== null && rate.high !== null
      ? `, ${Math.round(rate.low * 100)}–${Math.round(rate.high * 100)}%`
      : "";
  return `${percent(rate)} (n = ${rate.count}${range})`;
}

/** Each measure's name, and how a version doing better and worse at it reads. */
export const MEASURES: Record<
  OutcomeMeasure,
  { label: string; better: string; worse: string }
> = {
  successRate: {
    label: "Success rate",
    better: "succeeds more often",
    worse: "succeeds less often",
  },
  firstRoundPassRate: {
    label: "First-round pass rate",
    better: "passes its checks first time more often",
    worse: "passes its checks first time less often",
  },
  acceptedAsDelivered: {
    label: "Accepted as delivered",
    better: "has its results accepted unchanged more often",
    worse: "has its results accepted unchanged less often",
  },
  rejectionRate: {
    label: "Rejection rate",
    better: "has its results rejected less often",
    worse: "has its results rejected more often",
  },
  mergedRate: {
    label: "Merged pull requests",
    better: "gets its pull requests merged more often",
    worse: "gets its pull requests merged less often",
  },
  ratedGood: {
    label: "Rated good",
    better: "is rated good more often",
    worse: "is rated good less often",
  },
};

/**
 * A comparison's verdict on one measure, in words: "Version 7 succeeds more
 * often than version 6: 84% (n = 112) against 71% (n = 140)."
 */
export function verdictSentence(
  measure: OutcomeMeasure,
  verdict: Verdict,
  version: { number: number; rate: Rate },
  against: { number: number; rate: Rate },
): string {
  const figures = `${percent(version.rate)} (n = ${version.rate.count}) against ${percent(against.rate)} (n = ${against.rate.count})`;
  const { label, better, worse } = MEASURES[measure];
  switch (verdict) {
    case "better":
    case "worse":
      return `Version ${version.number} ${verdict === "better" ? better : worse} than version ${against.number}: ${figures}.`;
    case "no_clear_difference":
      return `${label}: no clear difference between version ${version.number} and version ${against.number}, ${figures}.`;
    case "too_few":
      return `${label}: too few outcomes to tell (n = ${version.rate.count} against ${against.rate.count}; ${MIN_OUTCOMES} each are needed).`;
  }
}

/** How a failure reason reads. */
export function failureReasonLabel(reason: string): string {
  const known: Record<string, string> = {
    agent_failed: "The agent failed",
    verification_failed: "Verification failed",
    timeout: "Timed out",
    infrastructure: "Infrastructure",
    policy_denied: "Denied by policy",
    budget_exceeded: "Budget ran out",
    rejected: "Rejected by a reviewer",
    subtask_failed: "A subtask failed",
    access_denied: "Access denied",
    scaffold_failed: "Its scaffold couldn't be written",
  };
  return known[reason] ?? reason.replaceAll("_", " ");
}

/** A duration in seconds as minutes or hours: "4 min", "2.5 h". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

/**
 * What a regression Kriterion detected reads as: the latest version did
 * clearly worse on a measure than the one before, figures from when it was
 * found (`agent-version.regression-detected`, docs/outcomes.md).
 */
export function regressionSentence(
  regression: {
    measure: "successRate" | "firstRoundPassRate";
    version: { hits: number; count: number };
    previous: { hits: number; count: number };
    detectedAt: string;
  },
  version: number,
  previous: number,
): string {
  const share = ({ hits, count }: { hits: number; count: number }) =>
    `${count ? Math.round((hits / count) * 100) : 0}% (n = ${count})`;
  return `Found on ${regression.detectedAt.slice(0, 10)}: version ${version} ${MEASURES[regression.measure].worse} than version ${previous}, ${share(regression.version)} against ${share(regression.previous)}. The organization's owners and admins were told; publishing an earlier version again is up to you.`;
}

/** One row of a skill's quality per version: its versions newest first, then the outcomes of the same agent versions that didn't read it. */
export type SkillVersionRow = {
  key: string;
  label: string;
  measures: OutcomeMeasures;
};

/**
 * Kriterion's `groupBy=skill_version&skill=<name>` groups as rows: keys
 * `name@version` (newest version first), the null group last, "Without
 * it" (its agent versions' outcomes that read no version of it).
 */
export function skillVersionRows(
  groups: readonly OutcomeGroup[],
  skillName: string,
): SkillVersionRow[] {
  const prefix = `${skillName}@`;
  const versionOf = (key: string) => Number(key.slice(prefix.length));
  const versions = groups
    .filter((group) => group.key?.startsWith(prefix))
    .map((group) => ({
      key: group.key!,
      label: `Version ${group.key!.slice(prefix.length)}`,
      measures: group.measures,
    }))
    .sort((a, b) => versionOf(b.key) - versionOf(a.key));
  const without = groups.find((group) => group.key === null);
  return without && without.measures.outcomes > 0
    ? [
        ...versions,
        { key: "without", label: "Without it", measures: without.measures },
      ]
    : versions;
}
