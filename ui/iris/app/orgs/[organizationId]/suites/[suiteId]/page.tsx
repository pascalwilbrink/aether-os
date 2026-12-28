import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import type { SuiteCase, SuiteVersion } from "@/lib/api";
import {
  getSuite,
  listEvaluators,
  listSuiteVersions,
} from "@/lib/api/kriterion";
import { requireOrganization } from "@/lib/auth/current";
import { suiteCasesText } from "@/lib/evaluations";
import { formatTime } from "@/lib/tasks";

import { archiveSuiteAction } from "../actions";
import { SuiteFromTasksForm, SuiteVersionForm } from "../suite-forms";

type Props = PageProps<"/orgs/[organizationId]/suites/[suiteId]">;

/** A suite: its versions' cases, archiving, and the next version. */
export default function SuitePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Suite {...props} />
    </Suspense>
  );
}

async function Suite({ params }: Props) {
  const { organizationId, suiteId } = await params;
  const base = `/orgs/${organizationId}/suites`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${base}/${suiteId}`,
  );
  const [suite, versions, evaluators] = await Promise.all([
    getSuite(token, organizationId, suiteId),
    listSuiteVersions(token, organizationId, suiteId),
    listEvaluators(token, organizationId).catch((error: unknown) => {
      unstable_rethrow(error);
      return { items: [] };
    }),
  ]);
  const ref = { organizationId, suiteId };
  const [latest] = versions.items;
  const judges = evaluators.items.filter(
    (evaluator) =>
      evaluator.status === "active" && evaluator.publishedVersionId,
  );
  const active = suite.status === "active";

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={base} className="underline">
              Suites
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">{suite.name}</h1>
          {suite.description ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {suite.description}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-zinc-500">
            {!active
              ? "Archived: no new versions or evaluations."
              : latest
                ? `New evaluations use version ${latest.version} unless they name another.`
                : "No cases yet: write its first version."}
          </p>
        </div>
        {active ? (
          <ActionButton
            action={archiveSuiteAction.bind(null, ref)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmText={`Archive ${suite.name}? No new evaluations can use it; earlier ones keep their results.`}
          />
        ) : null}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Versions</h2>
        {versions.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No versions yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {versions.items.map((version) => (
              <li key={version.id}>
                <VersionDetails
                  version={version}
                  open={version.id === latest.id}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {active ? (
        <section className="space-y-3">
          <h2 className="font-medium">
            {latest
              ? `New version, from version ${latest.version}`
              : "First version"}
          </h2>
          {judges.length > 0 ? (
            <div className="text-sm text-zinc-600 dark:text-zinc-400">
              Evaluators a <code>judge</code> check can name:
              <ul className="mt-1 space-y-0.5">
                {judges.map((judge) => (
                  <li key={judge.id}>
                    {judge.name}:{" "}
                    <code className="text-xs">{`{"type": "judge", "evaluatorId": "${judge.id}"}`}</code>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <SuiteVersionForm suite={ref} cases={suiteCasesText(latest?.cases)} />
        </section>
      ) : null}

      {active ? (
        <section className="space-y-3">
          <h2 className="font-medium">New version from tasks</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Real work makes the best cases: the briefs and checks of tasks
            people ran, read from Hephaestus as they were given.
          </p>
          <SuiteFromTasksForm suite={ref} />
        </section>
      ) : null}
    </div>
  );
}

const checkLabel = (criterion: SuiteCase["acceptanceCriteria"][number]) =>
  criterion.check.type === "command"
    ? "a command"
    : criterion.check.type === "judge"
      ? "a judge"
      : "its artifacts";

function VersionDetails({
  version,
  open,
}: {
  version: SuiteVersion;
  open: boolean;
}) {
  return (
    <details
      open={open}
      className="rounded-md border border-zinc-200 dark:border-zinc-800"
    >
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-2 text-sm">
        <span className="font-medium">Version {version.version}</span>
        <span className="text-zinc-500">
          {version.cases.length} case{version.cases.length === 1 ? "" : "s"} ·
          written {formatTime(version.createdAt)}
        </span>
      </summary>
      <ul className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
        {version.cases.map((entry) => (
          <li key={entry.key} className="space-y-1 px-4 py-2">
            <p>
              <span className="font-medium">{entry.title}</span>{" "}
              <span className="font-mono text-xs text-zinc-500">
                {entry.key}
              </span>
            </p>
            <p className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">
              {entry.description}
            </p>
            {entry.repository || entry.inputFiles?.length ? (
              <p className="text-xs text-zinc-500">
                {entry.repository ? (
                  <>
                    Replays its repository at{" "}
                    <code>{entry.repository.baseCommit.slice(0, 12)}</code>
                  </>
                ) : null}
                {entry.repository && entry.inputFiles?.length
                  ? ", with "
                  : null}
                {entry.inputFiles?.length
                  ? `${entry.repository ? "" : "With "}${entry.inputFiles.length} input file${entry.inputFiles.length === 1 ? "" : "s"}`
                  : null}
                ; runs only in its project&apos;s evaluations.
              </p>
            ) : null}
            <ul className="list-disc pl-5 text-zinc-600 dark:text-zinc-400">
              {entry.acceptanceCriteria.map((criterion) => (
                <li key={criterion.key}>
                  {criterion.description}{" "}
                  <span className="text-xs text-zinc-500">
                    (checked by {checkLabel(criterion)})
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}
