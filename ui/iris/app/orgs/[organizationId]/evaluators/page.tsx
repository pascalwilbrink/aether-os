import Link from "next/link";
import { Suspense } from "react";

import { listEvaluators } from "@/lib/api/kriterion";
import { requireOrganization } from "@/lib/auth/current";

import { NewEvaluatorForm } from "./evaluator-forms";

type Props = PageProps<"/orgs/[organizationId]/evaluators">;

/** Kriterion's evaluators: LLM judges for `judge` criteria, in versions. */
export default function EvaluatorsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Evaluators {...props} />
    </Suspense>
  );
}

async function Evaluators({ params }: Props) {
  const { organizationId } = await params;
  const base = `/orgs/${organizationId}/evaluators`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    base,
  );
  const evaluators = await listEvaluators(token, organizationId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`/orgs/${organizationId}/agents`} className="underline">
              Agents
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">Evaluators</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            LLM judges: a rubric, a model and a pass threshold, in versions. A
            task&apos;s <code>judge</code> criterion names one, and its
            published version scores the task&apos;s result.
          </p>
        </div>
        <Link
          href={`/orgs/${organizationId}/suites`}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Suites
        </Link>
      </div>

      {evaluators.items.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No evaluators yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {evaluators.items.map((evaluator) => (
            <li key={evaluator.id}>
              <Link
                href={`${base}/${evaluator.id}`}
                className="block px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <span className="font-medium">{evaluator.name}</span>{" "}
                <span className="text-xs text-zinc-500">
                  {evaluator.status === "archived"
                    ? "archived"
                    : evaluator.publishedVersionId
                      ? "published"
                      : "nothing published"}
                </span>
                {evaluator.description ? (
                  <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                    {evaluator.description}
                  </span>
                ) : null}
                <span className="block font-mono text-xs text-zinc-500">
                  {evaluator.id}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">New evaluator</h2>
        <NewEvaluatorForm organizationId={organizationId} />
      </section>
    </div>
  );
}
