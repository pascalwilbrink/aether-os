import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { getAgent, listAgentVersions } from "@/lib/api/agora";
import { getEvaluationComparison, getSuite } from "@/lib/api/kriterion";
import type { KriterionSchema } from "@/lib/api";
import { requireOrganization } from "@/lib/auth/current";
import {
  cancellationText,
  comparisonSentence,
  dollars,
  evaluationStatusClasses,
  evaluationStatusLabel,
  percent,
  type ComparedMeasure,
} from "@/lib/evaluations";
import { formatTime } from "@/lib/tasks";

import { cancelComparisonAction } from "../../actions";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/evaluations/comparisons/[comparisonId]">;

type Side = KriterionSchema<"ComparisonSide">;

/** Two versions of an agent on one suite, side by side, case by case. */
export default function ComparisonPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Comparison {...props} />
    </Suspense>
  );
}

const settledNull = <T,>(promise: Promise<T>) =>
  promise.catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });

const MEASURES: { key: ComparedMeasure; label: string }[] = [
  { key: "passRate", label: "Passed" },
  { key: "firstRoundPassRate", label: "In the first round" },
  { key: "meanJudgeScore", label: "Judges' score" },
  { key: "meanRounds", label: "Rounds" },
];

const VERDICT_CLASSES: Record<string, string> = {
  better: "text-emerald-700 dark:text-emerald-300",
  worse: "text-red-700 dark:text-red-300",
};

async function Comparison({ params }: Props) {
  const { organizationId, projectId, comparisonId } = await params;
  const project = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${project}/evaluations/comparisons/${comparisonId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    path,
  );
  const comparison = await getEvaluationComparison(
    token,
    organizationId,
    projectId,
    comparisonId,
  );
  const [suite, agent, versions] = await Promise.all([
    settledNull(getSuite(token, organizationId, comparison.suiteId)),
    settledNull(getAgent(token, organizationId, comparison.agentId)),
    settledNull(listAgentVersions(token, organizationId, comparison.agentId)),
  ]);
  const number = (id: string) =>
    versions?.items.find((version) => version.id === id)?.version;
  const name = (id: string, capital: boolean) => {
    const n = number(id);
    const word = capital ? "Version" : "version";
    return n === undefined ? `${word} ?` : `${word} ${n}`;
  };
  const candidate = name(comparison.candidateAgentVersionId, true);
  const baseline = name(comparison.baselineAgentVersionId, false);
  const stopped = cancellationText(comparison.candidate);
  const sides = [
    {
      label: `Baseline: ${name(comparison.baselineAgentVersionId, false)}`,
      evaluation: comparison.baseline,
    },
    {
      label: `Candidate: ${name(comparison.candidateAgentVersionId, false)}`,
      evaluation: comparison.candidate,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`${project}/evaluations`} className="underline">
              Evaluations
            </Link>
          </p>
          <h2 className="text-xl font-semibold">
            <Link
              href={`/orgs/${organizationId}/agents/${comparison.agentId}`}
              className="hover:underline"
            >
              {agent?.name ?? "An agent"}
            </Link>
            : {candidate.toLowerCase()} against {baseline} on{" "}
            <Link
              href={`/orgs/${organizationId}/suites/${comparison.suiteId}`}
              className="hover:underline"
            >
              {suite?.name ?? "a suite"}
            </Link>{" "}
            version {comparison.suiteVersion}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-500">
            <span
              className={`rounded px-1.5 py-0.5 text-xs ${evaluationStatusClasses(comparison.status)}`}
            >
              {evaluationStatusLabel(comparison.status)}
            </span>
            {comparison.repetitions > 1
              ? `${comparison.repetitions} repetitions per case · `
              : null}
            started {formatTime(comparison.createdAt)}
            {comparison.completedAt
              ? ` · finished ${formatTime(comparison.completedAt)}`
              : null}
          </p>
          {comparison.heldOutCaseKeys.length > 0 ? (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Held out:{" "}
              {comparison.heldOutCaseKeys.length === 1
                ? "1 case was"
                : `${comparison.heldOutCaseKeys.length} cases were`}{" "}
              made from the tasks the candidate was learned from, so they
              weren&apos;t run (
              {comparison.heldOutCaseKeys.map((key, index) => (
                <span key={key}>
                  {index > 0 ? ", " : null}
                  <code className="text-xs">{key}</code>
                </span>
              ))}
              ).
            </p>
          ) : null}
          {comparison.status === "cancelled" && stopped ? (
            <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
              {stopped}
            </p>
          ) : null}
        </div>
        {comparison.status === "running" ? (
          <ActionButton
            action={cancelComparisonAction.bind(null, {
              organizationId,
              projectId,
              comparisonId,
            })}
            label="Cancel"
            pendingLabel="Cancelling…"
            confirmText="Cancel this comparison? Both versions' unfinished tasks are cancelled; the results so far stay."
          />
        ) : null}
      </div>

      <section className="space-y-3">
        <h3 className="font-medium">Verdict</h3>
        {comparison.verdicts ? (
          <ul className="space-y-1 text-sm">
            {MEASURES.map(({ key }) => {
              const paired = comparison.verdicts![key];
              return (
                <li
                  key={key}
                  className={VERDICT_CLASSES[paired.verdict] ?? undefined}
                >
                  {comparisonSentence(key, paired, candidate, baseline)}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {comparison.status === "running"
              ? "Kriterion gives its verdict once both versions have run every case."
              : "No verdict: the comparison was cancelled before both versions finished."}
          </p>
        )}
        <p className="text-xs text-zinc-500">
          Each case is a win for the version that passed more of its
          repetitions; a sign test over the cases that differ says whether the
          difference is clear at 5%. Scores and rounds compare each case&apos;s
          means, with a 95% interval. What this shows is these cases, this time:
          not why, and not every kind of work.
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="font-medium">Side by side</h3>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1 pr-3 font-normal"></th>
              {MEASURES.map(({ key, label }) => (
                <th key={key} className="py-1 pr-3 font-normal">
                  {label}
                </th>
              ))}
              <th className="py-1 pr-3 font-normal">Cost</th>
              <th className="py-1 font-normal">Evaluation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {sides.map(({ label, evaluation }) => (
              <tr key={evaluation.id}>
                <td className="py-2 pr-3 font-medium">{label}</td>
                <td className="py-2 pr-3">
                  {percent(evaluation.summary.passRate)}
                </td>
                <td className="py-2 pr-3">
                  {percent(evaluation.summary.firstRoundPassRate)}
                </td>
                <td className="py-2 pr-3">
                  {percent(evaluation.summary.meanJudgeScore)}
                </td>
                <td className="py-2 pr-3">
                  {evaluation.summary.meanRounds === null
                    ? "–"
                    : evaluation.summary.meanRounds.toFixed(1)}
                </td>
                <td className="py-2 pr-3">{dollars(evaluation.costUsd)}</td>
                <td className="py-2">
                  <Link
                    href={`${project}/evaluations/${evaluation.id}`}
                    className="underline"
                  >
                    {evaluationStatusLabel(evaluation.status)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-3">
        <h3 className="font-medium">Case by case</h3>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1 pr-3 font-normal">Case</th>
              <th className="py-1 pr-3 font-normal">Baseline</th>
              <th className="py-1 pr-3 font-normal">Candidate</th>
              <th className="py-1 font-normal">Better</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {comparison.cases.map((each) => (
              <tr key={each.caseKey} className="align-top">
                <td className="py-2 pr-3 font-mono text-xs">{each.caseKey}</td>
                <td className="py-2 pr-3">
                  <SideCell side={each.baseline} />
                </td>
                <td className="py-2 pr-3">
                  <SideCell side={each.candidate} />
                </td>
                <td className="py-2">
                  {each.passWinner === "candidate" ? (
                    <span className={VERDICT_CLASSES.better}>Candidate</span>
                  ) : each.passWinner === "baseline" ? (
                    <span className={VERDICT_CLASSES.worse}>Baseline</span>
                  ) : each.passWinner === "tie" ? (
                    "Same"
                  ) : (
                    <span className="text-zinc-500">Not yet</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** One side of a case: how many passed, rounds and the judges' score. */
function SideCell({ side }: { side: Side }) {
  if (side.finished === 0) {
    return (
      <span className="text-zinc-500">
        {side.results > 0 ? "Not finished" : "–"}
      </span>
    );
  }
  return (
    <span>
      {side.passed} of {side.finished} passed
      <span className="block text-xs text-zinc-500">
        {side.meanRounds === null
          ? "not verified"
          : `${side.meanRounds.toFixed(1)} rounds`}
        {side.meanJudgeScore === null
          ? ""
          : ` · judges ${percent(side.meanJudgeScore)}`}
      </span>
    </span>
  );
}
