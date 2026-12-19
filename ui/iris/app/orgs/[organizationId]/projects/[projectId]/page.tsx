import Link from "next/link";
import { Suspense } from "react";

import { buttonClass, cardClass, FilterChip, PageHeader } from "@aether-os/harmonia";

import { CopilotPageContext } from "@/app/components/page-context";
import { StatusBadge } from "@/app/components/status-badge";
import { listTasks } from "@/lib/api/hephaestus";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import {
  formatTime,
  isTaskStatus,
  statusLabel,
  TASK_STATUSES,
} from "@/lib/tasks";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]">;

/** A project's first tab: its tasks. The others are pages of their own (`project-tabs.tsx`). */
export default function ProjectPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Tasks {...props} />
    </Suspense>
  );
}

async function Tasks({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const { status: statusParam } = await searchParams;
  const status = isTaskStatus(statusParam) ? statusParam : undefined;
  const path = `/orgs/${organizationId}/projects/${projectId}`;
  const { accessToken: token } = await requireOrganization(organizationId, path);
  const [project, tasks] = await Promise.all([
    getProject(token, organizationId, projectId),
    listTasks(token, organizationId, projectId, { status }),
  ]);

  return (
    <div className="space-y-6">
      <CopilotPageContext
        description="The project the person is looking at, with its latest tasks"
        value={{
          name: project.name,
          slug: project.slug,
          ...(project.description ? { description: project.description } : {}),
          tasks: tasks.items.slice(0, 20).map(({ id, title, status }) => ({ id, title, status })),
        }}
      />
      <PageHeader title="Tasks">
        <Link href={`${path}/tasks/new`} className={buttonClass}>
          New task
        </Link>
      </PageHeader>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <nav
            className="flex flex-wrap gap-2 text-xs"
            aria-label="Filter by status"
          >
            <FilterChip href={path} active={!status}>
              All
            </FilterChip>
            {TASK_STATUSES.map((value) => (
              <FilterChip
                key={value}
                href={`${path}?status=${value}`}
                active={status === value}
              >
                {statusLabel(value)}
              </FilterChip>
            ))}
          </nav>
        </div>
        {tasks.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {status
              ? `No ${statusLabel(status).toLowerCase()} tasks.`
              : "No tasks yet."}
          </p>
        ) : (
          <div className={`${cardClass} overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="px-6 py-3 font-normal">Title</th>
                <th className="px-6 py-3 font-normal">Status</th>
                <th className="px-6 py-3 font-normal">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {tasks.items.map((task) => (
                <tr key={task.id}>
                  <td className="px-6 py-3.5">
                    <Link
                      href={`${path}/tasks/${task.id}`}
                      className="font-medium hover:underline"
                    >
                      {task.title}
                    </Link>
                    {task.parentTaskId ? (
                      <span className="ml-2 text-xs text-zinc-500">
                        subtask
                      </span>
                    ) : null}
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusBadge status={task.status} />
                  </td>
                  <td className="px-6 py-3.5 text-zinc-600 dark:text-zinc-400">
                    {formatTime(task.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  );
}
