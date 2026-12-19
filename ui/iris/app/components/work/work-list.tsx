import Link from "next/link";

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
import { NewWorkItemForm } from "./work-forms";

/**
 * The work of a scope (Ergon): a project's, or the organization's outside
 * any project; the first 100, newest first, filtered by status; children
 * under their parent's title; and a form for new work.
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
  const chip = (active: boolean) =>
    `rounded-full px-2 py-0.5 text-xs ${active ? "bg-violet-600 text-white" : "border border-zinc-300 dark:border-zinc-700"}`;

  return (
    <>
      <section className="space-y-3">
        <p className="text-sm">
          <Link href={queuePath(scope)} className="underline">
            Queues
          </Link>{" "}
          ·{" "}
          <Link href={templatePath(scope)} className="underline">
            Templates
          </Link>
        </p>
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
          <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel dark:divide-zinc-800 dark:border-zinc-800">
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

      <section className="space-y-3">
        <h2 className="font-medium">New work</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Or make it{" "}
          <Link href={templatePath(scope)} className="underline">
            from a template
          </Link>
          , with its parts and who is responsible.
        </p>
        <NewWorkItemForm scope={scope} />
      </section>
    </>
  );
}
