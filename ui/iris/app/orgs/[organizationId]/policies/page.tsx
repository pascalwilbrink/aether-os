import Link from "next/link";
import { Suspense } from "react";

import { listProjects } from "@/lib/api/polis";
import { listPolicySets } from "@/lib/api/themis";
import { requireOrganization } from "@/lib/auth/current";
import { scopeLabel } from "@/lib/policies";

import { NewPolicySetForm } from "./policy-forms";

type Props = PageProps<"/orgs/[organizationId]/policies">;

/** Policy sets (Themis): the organization's and agent sets, or a project's (`?project=`). */
export default function PoliciesPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Policies {...props} />
    </Suspense>
  );
}

async function Policies({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const { project } = await searchParams;
  const projectId =
    typeof project === "string" && project ? project : undefined;
  const base = `/orgs/${organizationId}/policies`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    projectId ? `${base}?project=${projectId}` : base,
  );
  const [sets, projects] = await Promise.all([
    listPolicySets(token, organizationId, projectId),
    listProjects(token, organizationId),
  ]);
  const active = projects.items.filter((entry) => entry.status === "active");
  const chosen = projects.items.find((entry) => entry.id === projectId);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={`/orgs/${organizationId}/settings`} className="underline">
            Settings
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Policies</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Rego policy sets that check agents&apos; model input, tool calls and
          output, which models they call, and which results need approval. Every
          run is checked by the platform&apos;s base policies, the
          organization&apos;s and its project&apos;s published sets, and the
          agent set its agent version pins; the strictest decision wins.
        </p>
      </div>

      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Whose sets">
        <Link
          href={base}
          aria-current={projectId ? undefined : "page"}
          className={`rounded-md px-3 py-1.5 ${projectId ? "hover:bg-zinc-100 dark:hover:bg-zinc-800" : "bg-zinc-200 font-medium dark:bg-zinc-800"}`}
        >
          Organization and agents
        </Link>
        {active.map((entry) => (
          <Link
            key={entry.id}
            href={`${base}?project=${entry.id}`}
            aria-current={entry.id === projectId ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 ${entry.id === projectId ? "bg-zinc-200 font-medium dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}
          >
            {entry.name}
          </Link>
        ))}
      </nav>

      <section className="space-y-3">
        <h2 className="font-medium">
          {chosen
            ? `${chosen.name}'s sets`
            : "The organization's and agent sets"}
        </h2>
        {sets.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No policy sets yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {sets.items.map((set) => (
              <li key={set.id}>
                <Link
                  href={`${base}/${set.id}`}
                  className="block px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                >
                  <span className="font-medium">{set.name}</span>{" "}
                  <span className="text-xs text-zinc-500">
                    {scopeLabel(set.scope)}
                    {set.status === "archived"
                      ? " · archived"
                      : set.publishedVersionId
                        ? " · published"
                        : " · nothing published"}
                  </span>
                  {set.description ? (
                    <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                      {set.description}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">New policy set</h2>
        <NewPolicySetForm
          organizationId={organizationId}
          projects={active.map(({ id, name }) => ({ id, name }))}
          projectId={chosen ? chosen.id : undefined}
        />
      </section>
    </div>
  );
}
