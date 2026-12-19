import Link from "next/link";
import { Suspense } from "react";

import {
  buttonClass,
  DataTable,
  FilterChip,
  NameCell,
  PageHeader,
} from "@aether-os/harmonia";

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
  const { accessToken: token } = await requireOrganization(
    organizationId,
    path,
  );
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
          tasks: tasks.items
            .slice(0, 20)
            .map(({ id, title, status }) => ({ id, title, status })),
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
          <DataTable
            rows={tasks.items}
            rowKey={(task) => task.id}
            empty="No tasks yet."
            columns={[
              {
                key: "title",
                label: "Title",
                cell: (task) => (
                  <NameCell
                    name={task.title}
                    detail={task.parentTaskId ? "Subtask" : undefined}
                    href={`${path}/tasks/${task.id}`}
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                cell: (task) => <StatusBadge status={task.status} />,
              },
              {
                key: "created",
                label: "Created",
                cell: (task) => formatTime(task.createdAt),
              },
            ]}
          />
        )}
      </section>
    </div>
  );
}
