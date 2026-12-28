import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { getAgent, listAgentVersions } from "@/lib/api/agora";
import {
  getEvaluation,
  getEvaluationUsage,
  getSuite,
  listEvaluationResults,
} from "@/lib/api/kriterion";
import { requireOrganization } from "@/lib/auth/current";
import {
  cancellationText,
  dollars,
  evaluationStatusClasses,
  evaluationStatusLabel,
  percent,
  resultPassed,
  resultStatusLabel,
} from "@/lib/evaluations";
import { formatTime } from "@/lib/tasks";

import { cancelEvaluationAction } from "../actions";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/evaluations/[evaluationId]">;

/** An evaluation: its summary, each case's result linked to its task, its cost, Cancel. */
export default function EvaluationPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Evaluation {...props} />
    </Suspense>
  );
}

const settledNull = <T,>(promise: Promise<T>) =>
  promise.catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });

async function Evaluation({ params }: Props) {
  const { organizationId, projectId, evaluationId } = await params;
  const project = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${project}/evaluations/${evaluationId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    path,
  );
  const [evaluation, results] = await Promise.all([
    getEvaluation(token, organizationId, projectId, evaluationId),
    listEvaluationResults(token, organizationId, projectId, evaluationId),
  ]);
  const [suite, agent, versions, usage] = await Promise.all([
    settledNull(getSuite(token, organizationId, evaluation.suiteId)),
    settledNull(getAgent(token, organizationId, evaluation.agentId)),
    settledNull(listAgentVersions(token, organizationId, evaluation.agentId)),
    // Kriterion asks Pylon: what it costs now, more than the last check.
    settledNull(
      getEvaluationUsage(token, organizationId, projectId, evaluationId),
    ),
  ]);
  const agentVersion = versions?.items.find(
    (version) => version.id === evaluation.agentVersionId,
  );
  const { summary } = evaluation;
  const finished =
    summary.succeeded +
    summary.failed +
    summary.cancelled +
    summary.rejected +
    summary.awaitingReview;
  const stopped = cancellationText(evaluation);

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
              href={`/orgs/${organizationId}/agents/${evaluation.agentId}`}
              className="hover:underline"
            >
              {agent?.name ?? "An agent"}
            </Link>
            {agentVersion ? ` version ${agentVersion.version}` : null} on{" "}
            <Link
              href={`/orgs/${organizationId}/suites/${evaluation.suiteId}`}
              className="hover:underline"
            >
              {suite?.name ?? "a suite"}
            </Link>{" "}
            version {evaluation.suiteVersion}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-500">
            <span
              className={`rounded px-1.5 py-0.5 text-xs ${evaluationStatusClasses(evaluation.status)}`}
            >
              {evaluationStatusLabel(evaluation.status)}
            </span>
            {evaluation.repetitions > 1
              ? `${evaluation.repetitions} repetitions per case · `
              : null}
            started {formatTime(evaluation.createdAt)}
            {evaluation.completedAt
              ? ` · finished ${formatTime(evaluation.completedAt)}`
              : null}
          </p>
          {stopped ? (
            <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
              {stopped}
            </p>
          ) : null}
          {evaluation.leftOutCaseKeys.length > 0 ? (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Left out:{" "}
              {evaluation.leftOutCaseKeys.length === 1
                ? "1 case uses"
                : `${evaluation.leftOutCaseKeys.length} cases use`}{" "}
              another project&apos;s repository or files, so it runs only in
              that project (
              {evaluation.leftOutCaseKeys.map((key, index) => (
                <span key={key}>
                  {index > 0 ? ", " : null}
                  <code className="text-xs">{key}</code>
                </span>
              ))}
              ).
            </p>
          ) : null}
        </div>
        {evaluation.status === "running" ? (
          <ActionButton
            action={cancelEvaluationAction.bind(null, {
              organizationId,
              projectId,
              evaluationId,
            })}
            label="Cancel"
            pendingLabel="Cancelling…"
            confirmText="Cancel this evaluation? Its unfinished tasks are cancelled; the results so far stay."
          />
        ) : null}
      </div>

      <section className="space-y-3">
        <h3 className="font-medium">Summary</h3>
        <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Figure label="Passed" value={percent(summary.passRate)} />
          <Figure
            label="In the first round"
            value={percent(summary.firstRoundPassRate)}
          />
          <Figure
            label="Rounds, on average"
            value={
              summary.meanRounds === null ? "–" : summary.meanRounds.toFixed(1)
            }
          />
          <Figure
            label="Judges' mean score"
            value={percent(summary.meanJudgeScore)}
          />
          <Figure
            label="Finished"
            value={`${finished} of ${summary.results}`}
          />
          <Figure
            label="Cost"
            value={dollars(usage?.costUsd ?? evaluation.costUsd)}
            hint={
              evaluation.maxCostUsd
                ? `limit ${dollars(evaluation.maxCostUsd)}`
                : undefined
            }
          />
        </dl>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {summary.succeeded} passed
          {summary.awaitingReview
            ? ` (${summary.awaitingReview} more passed, with drafts policy kept for approval)`
            : ""}
          , {summary.failed} failed
          {summary.cancelled ? `, ${summary.cancelled} cancelled` : ""}
          {summary.rejected
            ? `, ${summary.rejected} refused by Hephaestus`
            : ""}
          .
          {usage
            ? ` ${usage.modelCalls} model calls, ${usage.inputTokens.toLocaleString("en")} tokens in and ${usage.outputTokens.toLocaleString("en")} out.`
            : " Usage is unavailable right now (Pylon or Kriterion isn't answering)."}
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="font-medium">Results</h3>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1 pr-3 font-normal">Case</th>
              <th className="py-1 pr-3 font-normal">Result</th>
              <th className="py-1 pr-3 font-normal">Rounds</th>
              <th className="py-1 pr-3 font-normal">Judges</th>
              <th className="py-1 font-normal">Task</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {results.map((result) => (
              <tr key={result.id} className="align-top">
                <td className="py-2 pr-3">
                  <span className="font-mono text-xs">{result.caseKey}</span>
                  {evaluation.repetitions > 1 ? (
                    <span className="text-zinc-500"> #{result.repetition}</span>
                  ) : null}
                </td>
                <td className="py-2 pr-3">
                  <span
                    className={
                      resultPassed(result.status)
                        ? "text-emerald-700 dark:text-emerald-300"
                        : result.status === "failed" ||
                            result.status === "rejected"
                          ? "text-red-700 dark:text-red-300"
                          : ""
                    }
                  >
                    {resultStatusLabel(result.status)}
                  </span>
                  {result.failureReason ? (
                    <span className="block text-xs text-zinc-500">
                      {result.failureReason}
                    </span>
                  ) : null}
                  {result.rejection ? (
                    <span className="block text-xs text-zinc-500">
                      {result.rejection.message}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3">
                  {result.rounds ?? "–"}
                  {result.firstRoundPassed ? (
                    <span className="text-xs text-zinc-500">
                      {" "}
                      (first passed)
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3">{percent(result.judgeScore)}</td>
                <td className="py-2">
                  {result.taskId ? (
                    <Link
                      href={`${project}/tasks/${result.taskId}`}
                      className="underline"
                    >
                      Open
                    </Link>
                  ) : (
                    "–"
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

function Figure({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-md border border-zinc-200 px-3 py-2 dark:border-zinc-800">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="text-lg font-semibold">{value}</dd>
      {hint ? <dd className="text-xs text-zinc-500">{hint}</dd> : null}
    </div>
  );
}
