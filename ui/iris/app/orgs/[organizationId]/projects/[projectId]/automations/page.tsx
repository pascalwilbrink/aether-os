import Link from "next/link";
import { Suspense } from "react";

import { buttonClass, CardGrid, PageHeader, pillClass } from "@aether-os/harmonia";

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
      <PageHeader
        title="Automations"
        count={automations.unavailable ? undefined : automations.items.length}
        description={
          <>
            Tasks that start themselves: when something happens on GitHub in
            this project&apos;s repositories, or when an agent is made
            responsible for work.
          </>
        }
      >
        <Link href={`${path}/automations/new`} className={buttonClass}>
          New automation
        </Link>
      </PageHeader>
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
        ) : (
          <CardGrid
            empty="No automations yet."
            items={automations.items.map((automation) => {
              const status = automationStatus(automation.status);
              const repository =
                links.items.find(
                  (link) => link.id === automation.trigger.repositoryLinkId,
                )?.repository.fullName ?? null;
              return {
                key: automation.id,
                href: `${path}/automations/${automation.id}`,
                title: automation.name,
                badge: (
                  <span className={`${pillClass} ${status.classes}`}>
                    {status.label}
                  </span>
                ),
                description: triggerSummary(automation.trigger, repository),
              };
            })}
          />
        )}
      </section>
    </div>
  );
}

/** Whether it starts agents on the work they're made responsible for. */
const startsAgents = ({ status, trigger }: Automation) =>
  status === "active" && trigger.type === "ergon.work-assigned";
