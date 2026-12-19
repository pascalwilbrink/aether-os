import Link from "next/link";

import { buttonClass, FilterChip, secondaryButtonClass } from "@aether-os/harmonia";
import { listWorkItems } from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { formatTime } from "@/lib/tasks";
import {
  assigneeName,
  priorityLabel,
  queuePath,
  templatePath,
  WORK_STATUSES,
  workPath,
  workStatus,
  workTypeLabel,
  type WorkItemStatus,
  type WorkScope,
} from "@/lib/work";

import { loadAssignees } from "./assignees";
import { WorkStatusChip } from "./status-chip";

/**
 * The work of a scope (Ergon): a project's, or the organization's outside
 * any project; the first 100, newest first, filtered by status; children
 * under their parent's title.
 */
export async function WorkList({
  token,
  scope,
  status,
}: {
  token: string;
  scope: WorkScope;
  status: WorkItemStatus | undefined;
}) {
  const path = workPath(scope);
  const [items, assignees] = await Promise.all([
    orUnavailable(
      listWorkItems(token, scope.organizationId, scope.projectId, { status }),
    ),
    loadAssignees(token, scope.organizationId),
  ]);
  const titles = new Map(items.items.map((item) => [item.id, item.title]));

  return (
    <>
      <section className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <FilterChip href={path} active={!status}>
            All
          </FilterChip>
          {WORK_STATUSES.map((value) => (
            <FilterChip
              key={value}
              href={`${path}?status=${value}`}
              active={status === value}
            >
              {workStatus(value).label}
            </FilterChip>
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
          <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel dark:divide-zinc-800 dark:border-zinc-800">
            {items.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-6 py-4 text-sm"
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
                  {item.parentId
                    ? ` · part of ${titles.get(item.parentId) ?? "other work"}`
                    : ""}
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
    </>
  );
}

/** The Work page's actions: its queues and templates, and making new work. */
export function WorkActions({ scope }: { scope: WorkScope }) {
  return (
    <>
      <Link href={queuePath(scope)} className={secondaryButtonClass}>
        Queues
      </Link>
      <Link href={templatePath(scope)} className={secondaryButtonClass}>
        Templates
      </Link>
      <Link href={`${workPath(scope)}/new`} className={buttonClass}>
        New work
      </Link>
    </>
  );
}
