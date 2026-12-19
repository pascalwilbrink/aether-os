import Link from "next/link";
import { Suspense } from "react";

import { buttonClass } from "@aether-os/harmonia";

import { listAutomations, type Automation } from "@/lib/api/kairos";
import { listRepositoryLinks, orUnavailable } from "@/lib/api/proxenos";
import { requireOrganization } from "@/lib/auth/current";
import { automationStatus, triggerSummary } from "@/lib/automations";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/automations">;

/** A project's automations: tasks that start themselves (docs/automations.md). */
export default function AutomationsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Automations {...props} />
    </Suspense>
  );
}

async function Automations({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const { missing } = await searchParams;
  const path = `/orgs/${organizationId}/projects/${projectId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${path}/automations`,
  );
  const [automations, links] = await Promise.all([
    orUnavailable(listAutomations(token, organizationId, projectId)),
    orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">Automations</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Tasks that start themselves: when something happens on GitHub in
            this project&apos;s repositories, or when an agent is made
            responsible for work.
          </p>
        </div>
        <Link
          href={`${path}/automations/new`}
          className={`${buttonClass} shrink-0`}
        >
          New automation
        </Link>
      </div>
      {missing === "work" && !automations.items.some(startsAgents) ? (
        <p
          role="alert"
          className="rounded-md bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          The project was created, but not the automation that starts agents on
          the work they&apos;re made responsible for. Make it with New
          automation: “An agent is made responsible for work”.
        </p>
      ) : null}
      <section className="space-y-3">
        {automations.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Automations can&apos;t be shown right now (Kairos isn&apos;t
            answering).
          </p>
        ) : automations.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No automations yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {automations.items.map((automation) => {
              const status = automationStatus(automation.status);
              const repository =
                links.items.find(
                  (link) => link.id === automation.trigger.repositoryLinkId,
                )?.repository.fullName ?? null;
              return (
                <li key={automation.id} className="py-2">
                  <Link
                    href={`${path}/automations/${automation.id}`}
                    className="font-medium hover:underline"
                  >
                    {automation.name}
                  </Link>
                  <span
                    className={`ml-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.classes}`}
                  >
                    {status.label}
                  </span>
                  <p className="text-zinc-600 dark:text-zinc-400">
                    {triggerSummary(automation.trigger, repository)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Whether it starts agents on the work they're made responsible for. */
const startsAgents = ({ status, trigger }: Automation) =>
  status === "active" && trigger.type === "ergon.work-assigned";
