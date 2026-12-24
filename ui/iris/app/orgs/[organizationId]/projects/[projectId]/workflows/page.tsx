import Link from "next/link";
import { Suspense } from "react";

import { orUnavailable } from "@/lib/api/http";
import { listWorkflows } from "@/lib/api/kairos";
import { requireOrganization } from "@/lib/auth/current";
import { workflowStatus } from "@/lib/workflows";

import { createWorkflowAction } from "./actions";
import { NewWorkflowForm } from "./workflow-forms";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/workflows">;

/** A project's workflows (docs/workflows.md): processes of steps, started by automations or by hand. */
export default function WorkflowsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Workflows {...props} />
    </Suspense>
  );
}

async function Workflows({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const { show } = await searchParams;
  const all = show === "all";
  const path = `/orgs/${organizationId}/projects/${projectId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${path}/workflows`,
  );
  const workflows = await orUnavailable(
    listWorkflows(token, organizationId, projectId, all ? undefined : "active"),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Workflows</h1>
        <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          Processes of steps: tasks agents do, approvals people give, waits,
          events, branches and work items. An automation starts one (its action:
          a workflow), or you start one by hand.
        </p>
      </div>
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-medium">
            {all ? "All workflows" : "Active workflows"}
          </h2>
          <Link
            href={`${path}/workflows${all ? "" : "?show=all"}`}
            className="text-sm underline"
          >
            {all ? "Active only" : "Show archived too"}
          </Link>
        </div>
        {workflows.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Workflows can&apos;t be shown right now (Kairos isn&apos;t
            answering).
          </p>
        ) : workflows.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No workflows yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {workflows.items.map((workflow) => {
              const status = workflowStatus(workflow.status);
              return (
                <li key={workflow.id} className="py-2">
                  <Link
                    href={`${path}/workflows/${workflow.id}`}
                    className="font-medium hover:underline"
                  >
                    {workflow.name}
                  </Link>
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${status.classes}`}
                  >
                    {status.label}
                  </span>
                  <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                    {workflow.publishedVersionId
                      ? `${workflow.latestVersion} ${workflow.latestVersion === 1 ? "version" : "versions"}, one published`
                      : workflow.latestVersion
                        ? "nothing published yet"
                        : "no versions yet"}
                  </span>
                  {workflow.description ? (
                    <p className="text-zinc-600 dark:text-zinc-400">
                      {workflow.description}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="text-lg font-medium">New workflow</h2>
        <NewWorkflowForm
          action={createWorkflowAction.bind(null, {
            organizationId,
            projectId,
          })}
        />
      </section>
    </div>
  );
}
