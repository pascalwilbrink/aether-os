/**
 * The Evaluations page: Kriterion's evaluators (the judges of `judge`
 * checks) with the version new checks pin, its suites, and every project's
 * latest evaluations with their pass rates and cost. Tested
 * (`evaluations.test.ts`).
 */

interface EvaluatorLike {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  publishedVersionId: string | null;
}

interface EvaluatorVersionLike {
  id: string;
  version: number;
  status: "draft" | "published" | "deprecated";
  model: { provider: string; model: string };
  passThreshold: number;
}

export interface EvaluatorRow {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  /** The version new `judge` checks pin, with its judge and threshold. */
  published: { version: number; model: string; passThreshold: number } | null;
  draft: number | null;
}

export function evaluatorRows(
  evaluators: EvaluatorLike[],
  versionsOf: Map<string, EvaluatorVersionLike[]>,
): EvaluatorRow[] {
  return [...evaluators]
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    )
    .map((evaluator) => {
      const versions = versionsOf.get(evaluator.id) ?? [];
      const published = versions.find(
        (v) => v.id === evaluator.publishedVersionId,
      );
      const drafts = versions
        .filter((v) => v.status === "draft")
        .map((v) => v.version);
      return {
        id: evaluator.id,
        name: evaluator.name,
        description: evaluator.description,
        status: evaluator.status,
        published: published
          ? {
              version: published.version,
              model: `${published.model.provider}/${published.model.model}`,
              passThreshold: published.passThreshold,
            }
          : null,
        draft: drafts.length ? Math.max(...drafts) : null,
      };
    });
}

interface SuiteLike {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  latestVersion: number;
}

export interface SuiteRow extends SuiteLike {
  /** Cases in its latest version; null when it has none yet or it couldn't be read. */
  cases: number | null;
  evaluations: number;
}

export function suiteRows(
  suites: SuiteLike[],
  casesOf: Map<string, number>,
  evaluations: { suiteId: string }[],
): SuiteRow[] {
  return [...suites]
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    )
    .map((suite) => ({
      ...suite,
      cases: casesOf.get(suite.id) ?? null,
      evaluations: evaluations.filter((e) => e.suiteId === suite.id).length,
    }));
}

type EvaluationStatus = "running" | "completed" | "cancelled";

interface EvaluationLike {
  id: string;
  projectId: string;
  suiteId: string;
  suiteVersion: number;
  agentId: string;
  status: EvaluationStatus;
  summary: { results: number; passRate: number | null };
  repetitions: number;
  createdAt: string;
  completedAt: string | null;
  costUsd: string | null;
  maxCostUsd: string | null;
  cancellation: { reason: string } | null;
}

export interface EvaluationRow {
  id: string;
  project: { id: string; name: string };
  suiteId: string;
  suite: string;
  suiteVersion: number;
  agent: { id: string; name: string };
  status: EvaluationStatus;
  results: number;
  passRate: number | null;
  costUsd: number | null;
  stoppedByCost: boolean;
  createdAt: string;
}

export interface Names {
  projects: Map<string, string>;
  suites: Map<string, string>;
  agents: Map<string, string>;
}

export function evaluationRows(
  evaluations: EvaluationLike[],
  names: Names,
): EvaluationRow[] {
  return [...evaluations]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((evaluation) => ({
      id: evaluation.id,
      project: {
        id: evaluation.projectId,
        name: names.projects.get(evaluation.projectId) ?? "A project",
      },
      suiteId: evaluation.suiteId,
      suite: names.suites.get(evaluation.suiteId) ?? "A suite",
      suiteVersion: evaluation.suiteVersion,
      agent: {
        id: evaluation.agentId,
        name: names.agents.get(evaluation.agentId) ?? "An agent",
      },
      status: evaluation.status,
      results: evaluation.summary.results,
      passRate: evaluation.summary.passRate,
      costUsd: evaluation.costUsd === null ? null : Number(evaluation.costUsd),
      stoppedByCost: evaluation.cancellation?.reason === "cost_limit",
      createdAt: evaluation.createdAt,
    }));
}

export const evaluationStatusLabel: Record<EvaluationStatus, string> = {
  running: "Running",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** "83%", or "—" without results. */
export const percent = (rate: number | null) =>
  rate === null ? "—" : `${Math.round(rate * 100)}%`;

/** "$0.42", or "—" when not known yet. */
export const dollars = (usd: number | null) =>
  usd === null
    ? "—"
    : `$${usd < 0.01 && usd > 0 ? usd.toFixed(4) : usd.toFixed(2)}`;

const DAY = 24 * 60 * 60 * 1000;

/** Running now, finished in the last 30 days, their mean pass rate and cost. */
export function evaluationTotals(rows: EvaluationRow[], now: Date) {
  const since = now.getTime() - 30 * DAY;
  const recent = rows.filter(
    (row) => row.status === "completed" && Date.parse(row.createdAt) >= since,
  );
  const rates = recent.flatMap((row) =>
    row.passRate === null ? [] : [row.passRate],
  );
  const costs = rows.filter((row) => Date.parse(row.createdAt) >= since);
  return {
    running: rows.filter((row) => row.status === "running").length,
    completed30d: recent.length,
    meanPassRate: rates.length
      ? rates.reduce((a, b) => a + b, 0) / rates.length
      : null,
    cost30d: costs.reduce((sum, row) => sum + (row.costUsd ?? 0), 0),
  };
}

/** The best pass rate each agent reached per suite, from its completed evaluations. */
export function agentSuiteResults(rows: EvaluationRow[]) {
  const best = new Map<
    string,
    { agent: string; suite: string; passRate: number; runs: number }
  >();
  for (const row of rows) {
    if (row.status !== "completed" || row.passRate === null) continue;
    const key = `${row.agent.id}:${row.suite}`;
    const seen = best.get(key);
    best.set(key, {
      agent: row.agent.name,
      suite: row.suite,
      passRate: Math.max(seen?.passRate ?? 0, row.passRate),
      runs: (seen?.runs ?? 0) + 1,
    });
  }
  return [...best.values()].sort(
    (a, b) => a.agent.localeCompare(b.agent) || a.suite.localeCompare(b.suite),
  );
}
