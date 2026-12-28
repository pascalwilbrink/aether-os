import Link from "next/link";
import { Suspense } from "react";

import { listAgents, listAgentVersions } from "@/lib/api/agora";
import { ApiError, orUnavailable } from "@/lib/api/http";
import {
  listEvaluationComparisons,
  listEvaluations,
  listSuites,
} from "@/lib/api/kriterion";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjectMemberships } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import {
  dollars,
  evaluable,
  evaluationStatusClasses,
  evaluationStatusLabel,
  percent,
  verdictLabel,
} from "@/lib/evaluations";
import { runnableServiceAccounts } from "@/lib/members";
import { formatTime } from "@/lib/tasks";

import { ComparisonForm } from "./comparison-form";
import { EvaluationForm } from "./evaluation-form";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/evaluations">;

/** A project's evaluations (Kriterion): agent versions run on suites, and starting one. */
export default function EvaluationsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Evaluations {...props} />
    </Suspense>
  );
}

/** Reading members needs `member:read`; without it, no service accounts to offer. */
const orEmpty = <T,>(
  promise: Promise<{ items: T[]; nextCursor: string | null }>,
) =>
  promise.catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 403)
      return { items: [] as T[], nextCursor: null };
    throw error;
  });

async function Evaluations({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const { suite, agentVersion } = await searchParams;
  const path = `/orgs/${organizationId}/projects/${projectId}/evaluations`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    path,
  );
  const [evaluations, comparisons, suites, agents, serviceAccounts, grants] =
    await Promise.all([
      orUnavailable(listEvaluations(token, organizationId, projectId)),
      orUnavailable(
        listEvaluationComparisons(token, organizationId, projectId),
      ),
      orUnavailable(listSuites(token, organizationId)),
      listAgents(token, organizationId),
      orEmpty(listServiceAccounts(token, organizationId)),
      listProjectMemberships(token, organizationId, projectId),
    ]);
  const active = agents.items.filter((agent) => agent.status === "active");
  // Hephaestus runs published and deprecated versions, and drafts whose
  // trial is open (docs/skill-evolution.md, Trial versions).
  const versions = await Promise.all(
    active.map((agent) => listAgentVersions(token, organizationId, agent.id)),
  );
  const agentChoices = active
    .map((agent, index) => ({
      id: agent.id,
      name: agent.name,
      versions: versions[index].items
        .filter(evaluable)
        .map(({ id, version, status }) => ({
          id,
          version,
          status: status === "draft" ? "trial" : status,
        })),
    }))
    .filter((agent) => agent.versions.length > 0);
  const agentNames = new Map(
    agents.items.map((agent) => [agent.id, agent.name]),
  );
  const versionNumbers = new Map(
    versions.flatMap((page) =>
      page.items.map((version) => [version.id, version.version] as const),
    ),
  );
  const suiteNames = new Map(
    suites.items.map((entry) => [entry.id, entry.name]),
  );
  const accounts = runnableServiceAccounts(serviceAccounts.items, grants.items);
  const choices = {
    suites: suites.items
      .filter((entry) => entry.status === "active" && entry.latestVersion > 0)
      .map(({ id, name, latestVersion }) => ({ id, name, latestVersion })),
    agents: agentChoices,
    serviceAccounts: accounts.map(({ id, name }) => ({ id, name })),
  };
  const version = (id: string) =>
    versionNumbers.has(id) ? `v${versionNumbers.get(id)}` : "a version";

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold">Evaluations</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          An agent version run on a suite&apos;s cases, each case a task of this
          project checked by its criteria: how often it passes, in how many
          rounds, what judges scored, and what it cost. Suites and evaluators
          are the organization&apos;s (
          <Link href={`/orgs/${organizationId}/suites`} className="underline">
            Suites
          </Link>
          ,{" "}
          <Link
            href={`/orgs/${organizationId}/evaluators`}
            className="underline"
          >
            Evaluators
          </Link>
          ).
        </p>
      </div>

      <section className="space-y-3">
        {evaluations.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Evaluations can&apos;t be shown right now (Kriterion isn&apos;t
            answering).
          </p>
        ) : evaluations.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No evaluations yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
            {evaluations.items.map((evaluation) => (
              <li key={evaluation.id}>
                <Link
                  href={`${path}/${evaluation.id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                >
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs ${evaluationStatusClasses(evaluation.status)}`}
                  >
                    {evaluationStatusLabel(evaluation.status)}
                  </span>
                  <span className="font-medium">
                    {agentNames.get(evaluation.agentId) ?? "An agent"}
                    {versionNumbers.has(evaluation.agentVersionId)
                      ? ` v${versionNumbers.get(evaluation.agentVersionId)}`
                      : ""}
                  </span>
                  <span className="text-zinc-500">
                    on {suiteNames.get(evaluation.suiteId) ?? "a suite"} v
                    {evaluation.suiteVersion}
                  </span>
                  <span className="ml-auto text-zinc-600 dark:text-zinc-400">
                    {percent(evaluation.summary.passRate)} passed ·{" "}
                    {dollars(evaluation.costUsd)} ·{" "}
                    {formatTime(evaluation.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-medium">Comparisons</h3>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Two versions of an agent on the same suite at once, judged case by
          case: whether a new version is clearly better, clearly worse, or
          neither.
        </p>
        {comparisons.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Comparisons can&apos;t be shown right now (Kriterion isn&apos;t
            answering).
          </p>
        ) : comparisons.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No comparisons yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
            {comparisons.items.map((comparison) => (
              <li key={comparison.id}>
                <Link
                  href={`${path}/comparisons/${comparison.id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                >
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs ${evaluationStatusClasses(comparison.status)}`}
                  >
                    {evaluationStatusLabel(comparison.status)}
                  </span>
                  <span className="font-medium">
                    {agentNames.get(comparison.agentId) ?? "An agent"}{" "}
                    {version(comparison.candidateAgentVersionId)} against{" "}
                    {version(comparison.baselineAgentVersionId)}
                  </span>
                  <span className="text-zinc-500">
                    on {suiteNames.get(comparison.suiteId) ?? "a suite"} v
                    {comparison.suiteVersion}
                  </span>
                  <span className="ml-auto text-zinc-600 dark:text-zinc-400">
                    {comparison.verdicts
                      ? verdictLabel(comparison.verdicts.passRate.verdict)
                      : "no verdict yet"}{" "}
                    · {formatTime(comparison.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {suites.unavailable ? null : (
          <details className="rounded-md border border-zinc-200 p-4 dark:border-zinc-800">
            <summary className="cursor-pointer text-sm font-medium">
              Compare two versions
            </summary>
            <div className="mt-3">
              <ComparisonForm
                project={{ organizationId, projectId }}
                idempotencyKey={crypto.randomUUID()}
                choices={choices}
              />
            </div>
          </details>
        )}
      </section>

      {suites.unavailable ? null : (
        <section className="space-y-3">
          <h3 className="font-medium">Start an evaluation</h3>
          <EvaluationForm
            project={{ organizationId, projectId }}
            idempotencyKey={crypto.randomUUID()}
            preselected={{
              ...(typeof suite === "string" ? { suite } : {}),
              ...(typeof agentVersion === "string" ? { agentVersion } : {}),
            }}
            choices={choices}
          />
        </section>
      )}
    </div>
  );
}
