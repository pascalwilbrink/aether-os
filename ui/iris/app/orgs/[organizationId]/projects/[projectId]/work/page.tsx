import Link from "next/link";
import { Suspense } from "react";

import { listWorkItems } from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { formatTime } from "@/lib/tasks";
import {
  assigneeName,
  isWorkItemStatus,
  priorityLabel,
  WORK_STATUSES,
  workStatus,
  workTypeLabel,
} from "@/lib/work";

import { loadAssignees } from "./assignees";
import { WorkStatusChip } from "./status-chip";
import { NewWorkItemForm } from "./work-forms";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/work">;

/** A project's work items (Ergon): filtered by status, and a form for a new one. */
export default function WorkPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Work {...props} />
    </Suspense>
  );
}

async function Work({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  const status = isWorkItemStatus(query.status) ? query.status : undefined;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${projectPath}/work`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const [project, items, assignees] = await Promise.all([
    getProject(token, organizationId, projectId),
    orUnavailable(listWorkItems(token, organizationId, projectId, status)),
    loadAssignees(token, organizationId),
  ]);
  const chip = (active: boolean) =>
    `rounded-full px-2 py-0.5 text-xs ${active ? "bg-indigo-600 text-white" : "border border-zinc-300 dark:border-zinc-700"}`;

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={projectPath} className="underline">
            {project.name}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Work</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          What the project has to do, and who does it: a person or an agent is
          responsible for each item. An agent made responsible starts on it
          when the project has an automation for assigned work.
        </p>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Link href={path} className={chip(!status)}>
            All
          </Link>
          {WORK_STATUSES.map((value) => (
            <Link
              key={value}
              href={`${path}?status=${value}`}
              className={chip(status === value)}
            >
              {workStatus(value).label}
            </Link>
          ))}
        </div>
        {items.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Work can&apos;t be shown right now (Ergon isn&apos;t answering).
          </p>
        ) : items.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {status ? "No work with this status." : "No work yet."}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {items.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm"
              >
                <WorkStatusChip status={item.status} />
                <Link
                  href={`${path}/${item.id}`}
                  className="font-medium hover:underline"
                >
                  {item.title}
                </Link>
                {item.blocked ? (
                  <span className="text-xs text-red-700 dark:text-red-400">
                    Blocked
                  </span>
                ) : null}
                <span className="text-xs text-zinc-500">
                  {workTypeLabel(item.type)} · {priorityLabel(item.priority)}
                  {item.dueAt ? ` · due ${formatTime(item.dueAt)}` : ""}
                </span>
                <span className="ml-auto text-xs text-zinc-600 dark:text-zinc-400">
                  {item.responsible
                    ? assigneeName(item.responsible, assignees.names)
                    : "No one responsible"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">New work</h2>
        <NewWorkItemForm project={{ organizationId, projectId }} />
      </section>
    </div>
  );
}
