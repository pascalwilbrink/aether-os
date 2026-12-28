import { TrendChart } from "@aether-os/design";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import type {
  OutcomeMeasures,
  OutcomeSummary,
  VersionComparison,
} from "@/lib/api";
import { getAgent, listAgentVersions } from "@/lib/api/agora";
import { ApiError } from "@/lib/api/http";
import {
  compareAgentVersions,
  listAgentOutcomes,
  summarizeAgentOutcomes,
} from "@/lib/api/kriterion";
import { listProjects } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import {
  failureReasonLabel,
  formatDuration,
  lastWeeks,
  MEASURES,
  MIN_OUTCOMES,
  publishMarkers,
  rateWithInterval,
  regressionSentence,
  verdictSentence,
  weeklyTrend,
  type OutcomeMeasure,
} from "@/lib/outcomes";
import { formatTime } from "@/lib/tasks";
import { dollars } from "@/lib/evaluations";

type Props = PageProps<"/orgs/[organizationId]/agents/[agentId]/outcomes">;

/**
 * Whether an agent is getting better: its weekly trend, its latest version
 * against the one before, failures by reason and the tasks behind them
 * (Kriterion's outcomes, ../docs/outcomes.md). Across the organization for
 * owners and admins (`org:insights:read`), else in a project the person
 * works in.
 */
export default function AgentOutcomesPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <AgentOutcomes {...props} />
    </Suspense>
  );
}

/** Kriterion's answer, or why there's none: forbidden, or nothing yet. */
async function attempt<T>(call: Promise<T>): Promise<T | "forbidden" | "none"> {
  try {
    return await call;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError && error.status === 403) return "forbidden";
    if (error instanceof ApiError && error.status === 404) return "none";
    throw error;
  }
}

async function AgentOutcomes({ params, searchParams }: Props) {
  const { organizationId, agentId } = await params;
  const { projectId: chosen } = await searchParams;
  const projectId = typeof chosen === "string" && chosen ? chosen : undefined;
  const path = `/orgs/${organizationId}/agents/${agentId}/outcomes`;
  const session = await requireOrganization(
    organizationId,
    projectId ? `${path}?projectId=${projectId}` : path,
  );
  const token = session.accessToken;
  const weeks = lastWeeks(new Date());
  const from = `${weeks[0]}T00:00:00Z`;
  const [agent, versions, projects, trend, overall, comparison] =
    await Promise.all([
      getAgent(token, organizationId, agentId),
      listAgentVersions(token, organizationId, agentId),
      listProjects(token, organizationId),
      attempt(
        summarizeAgentOutcomes(token, organizationId, {
          groupBy: "week",
          agentId,
          projectId,
          from,
        }),
      ),
      attempt(
        summarizeAgentOutcomes(token, organizationId, {
          agentId,
          projectId,
          from,
        }),
      ),
      attempt(
        compareAgentVersions(token, organizationId, agentId, { projectId }),
      ),
    ]);
  const outcomes = projectId
    ? await attempt(
        listAgentOutcomes(token, organizationId, projectId, { agentId }),
      )
    : null;
  const numberOf = new Map(
    versions.items.map((version) => [version.id, version.version]),
  );
  const project = projects.items.find((entry) => entry.id === projectId);

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link
            href={`/orgs/${organizationId}/agents/${agentId}`}
            className="underline"
          >
            {agent.name}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Outcomes</h1>
        <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          How this agent&apos;s finished tasks went over the last {weeks.length}{" "}
          weeks
          {project ? ` in ${project.name}` : " across the organization"}:
          whether they succeeded, passed their checks first time, and were
          accepted by people. Evaluations aren&apos;t counted here. A figure
          from fewer than {MIN_OUTCOMES} tasks says little, so its range is
          shown.
        </p>
        <form className="mt-3 flex items-center gap-2 text-sm" action={path}>
          <label htmlFor="projectId">Project</label>
          <select
            id="projectId"
            name="projectId"
            defaultValue={projectId ?? ""}
            className="rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          >
            <option value="">The whole organization</option>
            {projects.items.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <button type="submit" className="underline">
            Show
          </button>
        </form>
      </div>

      {trend === "forbidden" ? (
        <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          Outcomes across the organization are for its owners and admins. Choose
          a project you work in above to see this agent&apos;s outcomes there.
        </p>
      ) : trend === "none" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No outcomes yet.
        </p>
      ) : (
        <>
          <Trend
            weeks={weeks}
            groups={trend.groups}
            versions={versions.items}
          />
          {overall !== "forbidden" && overall !== "none" ? (
            <Overall measures={overall.groups[0]?.measures} />
          ) : null}
          {comparison !== "forbidden" ? (
            <Comparison
              comparison={comparison === "none" ? null : comparison}
              numberOf={numberOf}
              organizationId={organizationId}
            />
          ) : null}
        </>
      )}

      {outcomes && outcomes !== "forbidden" && outcomes !== "none" ? (
        <section className="space-y-3">
          <h2 className="font-medium">Latest tasks in {project?.name}</h2>
          {outcomes.items.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No finished tasks yet.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-zinc-600 dark:text-zinc-400">
                <tr>
                  <th className="py-1 pr-4 font-normal">Finished</th>
                  <th className="py-1 pr-4 font-normal">Version</th>
                  <th className="py-1 pr-4 font-normal">Outcome</th>
                  <th className="py-1 pr-4 font-normal">Rounds</th>
                  <th className="py-1 pr-4 font-normal">Review</th>
                  <th className="py-1 pr-4 font-normal">Rating</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.items.map((outcome) => (
                  <tr
                    key={outcome.taskId}
                    className="border-t border-zinc-200 dark:border-zinc-800"
                  >
                    <td className="py-1 pr-4">
                      <Link
                        href={`/orgs/${organizationId}/projects/${outcome.projectId}/tasks/${outcome.taskId}`}
                        className="underline"
                      >
                        {outcome.finishedAt
                          ? formatTime(outcome.finishedAt)
                          : "–"}
                      </Link>
                    </td>
                    <td className="py-1 pr-4">
                      {numberOf.has(outcome.agentVersionId ?? "")
                        ? `v${numberOf.get(outcome.agentVersionId ?? "")}`
                        : "–"}
                    </td>
                    <td className="py-1 pr-4">
                      {outcome.status === "failed" && outcome.failureReason
                        ? `Failed: ${failureReasonLabel(outcome.failureReason).toLowerCase()}`
                        : outcome.status === "succeeded"
                          ? "Succeeded"
                          : "Cancelled"}
                    </td>
                    <td className="py-1 pr-4 tabular-nums">
                      {outcome.verificationRounds}
                    </td>
                    <td className="py-1 pr-4">
                      {REVIEW_LABELS[outcome.review] ?? outcome.review}
                    </td>
                    <td className="py-1 pr-4">
                      {outcome.feedbackGood > outcome.feedbackBad
                        ? "Good"
                        : outcome.feedbackBad > outcome.feedbackGood
                          ? "Bad"
                          : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}
    </div>
  );
}

const REVIEW_LABELS: Record<string, string> = {
  none: "–",
  approved: "Approved",
  approved_after_changes: "Approved after changes",
  rejected: "Rejected",
};

function Trend({
  weeks,
  groups,
  versions,
}: {
  weeks: string[];
  groups: OutcomeSummary["groups"];
  versions: { version: number; publishedAt?: string | null }[];
}) {
  const measures: OutcomeMeasure[] = ["successRate", "firstRoundPassRate"];
  const { counts, values } = weeklyTrend(weeks, groups, measures);
  const byWeek = new Map(groups.map((group) => [group.key, group.measures]));
  if (counts.every((count) => count === 0)) {
    return (
      <section className="space-y-3">
        <h2 className="font-medium">Week by week</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No finished tasks in these weeks.
        </p>
      </section>
    );
  }
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">Week by week</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Shaded weeks had fewer than {MIN_OUTCOMES} tasks; a dashed line marks
          where a version was published.
        </p>
      </div>
      <TrendChart
        label="Success rate and first-round pass rate per week"
        periods={weeks.map((week) => week.slice(5))}
        series={measures.map((measure) => ({
          name: MEASURES[measure].label,
          values: values[measure]!,
        }))}
        faint={counts.map((count) => count < MIN_OUTCOMES)}
        markers={publishMarkers(weeks, versions)}
        detail={(seriesIndex, periodIndex) => {
          const rate = byWeek.get(weeks[periodIndex]!)?.[
            measures[seriesIndex]!
          ];
          return rate ? `n = ${rate.count}` : "no tasks";
        }}
      />
    </section>
  );
}

function Overall({ measures }: { measures: OutcomeMeasures | undefined }) {
  if (!measures || measures.outcomes === 0) return null;
  const rates: OutcomeMeasure[] = [
    "successRate",
    "firstRoundPassRate",
    "acceptedAsDelivered",
    "rejectionRate",
    "mergedRate",
    "ratedGood",
  ];
  return (
    <section className="space-y-3">
      <h2 className="font-medium">
        All {measures.outcomes} tasks in these weeks
      </h2>
      <dl className="grid max-w-3xl grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
        {rates.map((measure) => (
          <div key={measure}>
            <dt className="text-zinc-600 dark:text-zinc-400">
              {MEASURES[measure].label}
            </dt>
            <dd className="tabular-nums">
              {rateWithInterval(measures[measure])}
            </dd>
          </div>
        ))}
        <div>
          <dt className="text-zinc-600 dark:text-zinc-400">
            Median time working
          </dt>
          <dd>{formatDuration(measures.medianDurationSeconds)}</dd>
        </div>
        <div>
          <dt className="text-zinc-600 dark:text-zinc-400">Mean judge score</dt>
          <dd className="tabular-nums">
            {measures.meanJudgeScore === null
              ? "–"
              : measures.meanJudgeScore.toFixed(2)}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-600 dark:text-zinc-400">Cost per success</dt>
          <dd className="tabular-nums">
            {dollars(measures.costPerSucceededTaskUsd)}
            {measures.costedOutcomes < measures.outcomes ? (
              <span className="ml-1 text-xs text-zinc-500">
                ({measures.costedOutcomes} of {measures.outcomes} costed)
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-600 dark:text-zinc-400">Without checks</dt>
          <dd className="tabular-nums">{measures.unchecked}</dd>
        </div>
      </dl>
      {measures.failuresByReason.length > 0 ? (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Why tasks failed</h3>
          <ul className="max-w-md space-y-1 text-sm">
            {measures.failuresByReason.map((failure) => (
              <li key={failure.reason} className="flex justify-between gap-4">
                <span>{failureReasonLabel(failure.reason)}</span>
                <span className="tabular-nums">{failure.count}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Comparison({
  comparison,
  numberOf,
  organizationId,
}: {
  comparison: VersionComparison | null;
  numberOf: Map<string, number>;
  organizationId: string;
}) {
  const version = comparison?.version;
  const against = comparison?.against;
  const number = (id: string) => numberOf.get(id) ?? 0;
  return (
    <section className="space-y-3">
      <h2 className="font-medium">The latest version against the one before</h2>
      {!version || !against || !comparison ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {version
            ? `Only version ${number(version.agentVersionId)} has finished tasks so far: nothing to compare it with.`
            : "No version has finished tasks yet."}
        </p>
      ) : (
        <>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {comparison.sameTemplates
              ? `On the ${comparison.taskTemplateIds.length === 1 ? "template" : `${comparison.taskTemplateIds.length} templates`} both versions ran, so the work is alike.`
              : "On all their tasks: they may have done different work."}{" "}
            Infrastructure failures aren&apos;t held against either.
          </p>
          {comparison.regressions.length > 0 ? (
            <div
              role="status"
              className="max-w-3xl space-y-1 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
            >
              <p className="font-medium">A regression</p>
              {comparison.regressions.map((regression) => (
                <p key={regression.id}>
                  {regressionSentence(
                    regression,
                    number(version.agentVersionId),
                    number(regression.previousAgentVersionId),
                  )}
                </p>
              ))}
            </div>
          ) : null}
          <ul className="max-w-3xl list-disc space-y-1 pl-5 text-sm">
            {comparison.verdicts.map((entry) => (
              <li key={entry.measure}>
                {verdictSentence(
                  entry.measure,
                  entry.verdict,
                  {
                    number: number(version.agentVersionId),
                    rate: version.measures[entry.measure],
                  },
                  {
                    number: number(against.agentVersionId),
                    rate: against.measures[entry.measure],
                  },
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-8 text-sm">
            {[version, against].map((compared) => (
              <div key={compared.agentVersionId} className="space-y-1">
                <p className="font-medium">
                  Version {number(compared.agentVersionId)}
                </p>
                <p className="text-zinc-600 dark:text-zinc-400">
                  {compared.measures.outcomes} tasks since{" "}
                  {compared.firstFinishedAt
                    ? formatTime(compared.firstFinishedAt)
                    : "–"}
                </p>
                {compared.evaluation ? (
                  <p>
                    <Link
                      href={`/orgs/${organizationId}/projects/${compared.evaluation.projectId}/evaluations/${compared.evaluation.evaluationId}`}
                      className="underline"
                    >
                      Evaluation
                    </Link>
                    :{" "}
                    {compared.evaluation.summary.passRate === null
                      ? "nothing scored yet"
                      : `${Math.round(compared.evaluation.summary.passRate * 100)}% of ${compared.evaluation.summary.results} cases passed`}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          {!version.evaluation || !against.evaluation ? null : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Both evaluations ran the same suite version, so they can be set
              side by side.
            </p>
          )}
        </>
      )}
    </section>
  );
}
