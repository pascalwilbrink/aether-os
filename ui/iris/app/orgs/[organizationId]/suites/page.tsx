import Link from "next/link";
import { Suspense } from "react";

import { listSuites } from "@/lib/api/kriterion";
import { requireOrganization } from "@/lib/auth/current";

import { NewSuiteForm } from "./suite-forms";

type Props = PageProps<"/orgs/[organizationId]/suites">;

/** Kriterion's suites: cases that agent versions are evaluated on, in versions. */
export default function SuitesPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Suites {...props} />
    </Suspense>
  );
}

async function Suites({ params }: Props) {
  const { organizationId } = await params;
  const base = `/orgs/${organizationId}/suites`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    base,
  );
  const suites = await listSuites(token, organizationId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`/orgs/${organizationId}/agents`} className="underline">
              Agents
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">Suites</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Cases to evaluate an agent version on: each a task&apos;s brief with
            acceptance criteria, in versions. Evaluations run from a
            project&apos;s Evaluations tab, one task per case and repetition.
          </p>
        </div>
        <Link
          href={`/orgs/${organizationId}/evaluators`}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Evaluators
        </Link>
      </div>

      {suites.items.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No suites yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {suites.items.map((suite) => (
            <li key={suite.id}>
              <Link
                href={`${base}/${suite.id}`}
                className="block px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <span className="font-medium">{suite.name}</span>{" "}
                <span className="text-xs text-zinc-500">
                  {suite.status === "archived"
                    ? "archived"
                    : suite.latestVersion
                      ? `version ${suite.latestVersion}`
                      : "no cases yet"}
                </span>
                {suite.description ? (
                  <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                    {suite.description}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">New suite</h2>
        <NewSuiteForm organizationId={organizationId} />
      </section>
    </div>
  );
}
