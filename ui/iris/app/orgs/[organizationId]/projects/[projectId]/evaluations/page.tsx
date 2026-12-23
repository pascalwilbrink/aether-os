import Link from "next/link";
import { Suspense } from "react";

import { listAgents, listAgentVersions } from "@/lib/api/agora";
import { ApiError, orUnavailable } from "@/lib/api/http";
import { listEvaluations, listSuites } from "@/lib/api/kriterion";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjectMemberships } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import {
  dollars,
  evaluationStatusClasses,
  evaluationStatusLabel,
  percent,
} from "@/lib/evaluations";
import { runnableServiceAccounts } from "@/lib/members";
import { formatTime } from "@/lib/tasks";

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
  const [evaluations, suites, agents, serviceAccounts, grants] =
    await Promise.all([
      orUnavailable(listEvaluations(token, organizationId, projectId)),
      orUnavailable(listSuites(token, organizationId)),
      listAgents(token, organizationId),
      orEmpty(listServiceAccounts(token, organizationId)),
      listProjectMemberships(token, organizationId, projectId),
    ]);
  const active = agents.items.filter(
    (agent) => agent.status === "active" && agent.latestVersionId,
  );
  // Hephaestus runs only published and deprecated versions.
  const versions = await Promise.all(
    active.map((agent) => listAgentVersions(token, organizationId, agent.id)),
  );
  const agentChoices = active
    .map((agent, index) => ({
      id: agent.id,
      name: agent.name,
      versions: versions[index].items
        .filter((version) => version.status !== "draft")
        .map(({ id, version, status }) => ({ id, version, status })),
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
            choices={{
              suites: suites.items
                .filter(
                  (entry) =>
                    entry.status === "active" && entry.latestVersion > 0,
                )
                .map(({ id, name, latestVersion }) => ({
                  id,
                  name,
                  latestVersion,
                })),
              agents: agentChoices,
              serviceAccounts: accounts.map(({ id, name }) => ({ id, name })),
            }}
          />
        </section>
      )}
    </div>
  );
}
