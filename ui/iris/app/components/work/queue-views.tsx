import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionButton } from "@aether-os/harmonia";
import {
  getWorkQueue,
  listWorkQueueItems,
  listWorkQueues,
} from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { formatTime } from "@/lib/tasks";
import {
  assigneeName,
  priorityLabel,
  queueFieldsOf,
  queuePath,
  queueSummary,
  workItemPath,
  workPath,
  workTypeLabel,
  type WorkScope,
} from "@/lib/work";

import { deleteWorkQueueAction } from "./actions";
import { loadAssignees } from "./assignees";
import { QueueForm, type AssigneeGroups } from "./queue-template-forms";
import { WorkStatusChip } from "./status-chip";

type Assignees = Awaited<ReturnType<typeof loadAssignees>>;

/** Everyone work can be assigned to, and who can own a queue (people and teams). */
export function assigneeGroups(assignees: Assignees): {
  everyone: AssigneeGroups;
  owners: AssigneeGroups;
} {
  const people = { label: "People", options: assignees.persons };
  const teams = { label: "Teams", options: assignees.teams };
  const nonEmpty = (groups: AssigneeGroups) =>
    groups.filter((group) => group.options.length > 0);
  return {
    everyone: nonEmpty([
      people,
      teams,
      { label: "Agents", options: assignees.agents },
      { label: "Councils", options: assignees.councils },
    ]),
    owners: nonEmpty([people, teams]),
  };
}

/** Teams as `teamId` choices. */
const teamChoices = (assignees: Assignees) =>
  assignees.teams.map((team) => ({
    value: team.value.replace(/^team:/, ""),
    label: team.label,
  }));

/** The crumbs above a Work subpage: what leads to Work, then Work. */
export function WorkCrumbs({
  scope,
  crumbs,
  extra = [],
}: {
  scope: WorkScope;
  crumbs: { href: string; label: string }[];
  extra?: { href: string; label: string }[];
}) {
  const all = [...crumbs, { href: workPath(scope), label: "Work" }, ...extra];
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      {all.map((crumb, index) => (
        <span key={crumb.href}>
          {index > 0 ? " / " : ""}
          <Link href={crumb.href} className="underline">
            {crumb.label}
          </Link>
        </span>
      ))}
    </p>
  );
}

/** The queues of a scope (Ergon): named filters over its work, and a form for a new one. */
export async function QueueList({
  token,
  scope,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  crumbs: { href: string; label: string }[];
}) {
  const [queues, assignees] = await Promise.all([
    orUnavailable(listWorkQueues(token, scope.organizationId, scope.projectId)),
    loadAssignees(token, scope.organizationId),
  ]);
  const groups = assigneeGroups(assignees);
  return (
    <div className="space-y-10">
      <div>
        <WorkCrumbs scope={scope} crumbs={crumbs} />
        <h1 className="text-3xl font-bold tracking-tight">Queues</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Named views of the work waiting for someone, such as triage or what a
          team reviews: each is a filter, so work shows up in it by itself.
        </p>
      </div>
      <section className="space-y-3">
        {queues.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Queues can&apos;t be shown right now (Ergon isn&apos;t answering).
          </p>
        ) : queues.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No queues yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel dark:divide-zinc-800 dark:border-zinc-800">
            {queues.items.map((queue) => (
              <li key={queue.id} className="space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3">
                  <Link
                    href={queuePath(scope, queue.id)}
                    className="font-medium hover:underline"
                  >
                    {queue.name}
                  </Link>
                  {queue.owner ? (
                    <span className="text-xs text-zinc-500">
                      looked after by{" "}
                      {assigneeName(queue.owner, assignees.names)}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {queueSummary(queue.filter, assignees.names)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-medium">New queue</h2>
        <QueueForm
          scope={scope}
          groups={groups.everyone}
          owners={groups.owners}
          teams={teamChoices(assignees)}
        />
      </section>
    </div>
  );
}

/** A queue: what it holds, the work in it now (oldest first), changing and deleting it. */
export async function QueueView({
  token,
  scope,
  queueId,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  queueId: string;
  crumbs: { href: string; label: string }[];
}) {
  const queue = await getWorkQueue(token, scope.organizationId, queueId);
  if (queue.projectId !== scope.projectId)
    redirect(
      queuePath(
        { organizationId: scope.organizationId, projectId: queue.projectId },
        queue.id,
      ),
    );
  const [items, assignees] = await Promise.all([
    orUnavailable(listWorkQueueItems(token, scope.organizationId, queueId)),
    loadAssignees(token, scope.organizationId),
  ]);
  const groups = assigneeGroups(assignees);
  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <WorkCrumbs
          scope={scope}
          crumbs={crumbs}
          extra={[{ href: queuePath(scope), label: "Queues" }]}
        />
        <h1 className="text-3xl font-bold tracking-tight">{queue.name}</h1>
        <p className="text-sm">
          {queueSummary(queue.filter, assignees.names)}
          {queue.owner
            ? ` Looked after by ${assigneeName(queue.owner, assignees.names)}.`
            : ""}
        </p>
        {queue.description ? (
          <p className="whitespace-pre-wrap text-sm text-zinc-600 dark:text-zinc-400">
            {queue.description}
          </p>
        ) : null}
      </div>
      <section className="space-y-3">
        <h2 className="font-medium">In the queue</h2>
        {items.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Its work can&apos;t be shown right now.
          </p>
        ) : items.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Nothing: no work matches it now.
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
                  href={workItemPath(item)}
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
                  {workTypeLabel(item.type)} · {priorityLabel(item.priority)} ·
                  since {formatTime(item.createdAt)}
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
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            Change the queue
          </summary>
          <div className="mt-3">
            <QueueForm
              scope={scope}
              queue={{
                queueId,
                version: queue.version,
                fields: queueFieldsOf(queue),
              }}
              groups={groups.everyone}
              owners={groups.owners}
              teams={teamChoices(assignees)}
            />
          </div>
        </details>
        <ActionButton
          action={deleteWorkQueueAction.bind(null, { ...scope, queueId })}
          label="Delete the queue"
          pendingLabel="Deleting…"
          confirm="Delete this queue? Its work stays as it is."
        />
      </section>
    </div>
  );
}
