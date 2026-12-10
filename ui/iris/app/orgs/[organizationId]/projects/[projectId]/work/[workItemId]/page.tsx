import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { StatusBadge } from "@/app/components/status-badge";
import {
  getWorkItem,
  listWorkActivity,
  listWorkAssignments,
  listWorkExecutions,
} from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { listAutomations } from "@/lib/api/kairos";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { formatTime, isTaskStatus } from "@/lib/tasks";
import {
  actionLabel,
  activitySentence,
  assigneeName,
  isOpen,
  priorityLabel,
  roleLabel,
  workActions,
  workTypeLabel,
  type WorkItem,
} from "@/lib/work";

import { endWorkAssignmentAction, transitionWorkItemAction } from "../actions";
import { loadAssignees } from "../assignees";
import { WorkStatusChip } from "../status-chip";
import { AssignForm } from "../work-forms";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/work/[workItemId]">;

/** A work item: its brief, status and transitions, who is assigned, its tasks and its record. */
export default function WorkItemPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <WorkItemView {...props} />
    </Suspense>
  );
}

function BriefList({
  title,
  items,
}: {
  title: string;
  items: WorkItem["requirements"];
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((item) => (
          <li key={item.key}>
            <span className="font-mono text-xs text-zinc-500">{item.key}</span>{" "}
            {item.description}
          </li>
        ))}
      </ul>
    </div>
  );
}

async function WorkItemView({ params }: Props) {
  const { organizationId, projectId, workItemId } = await params;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const workPath = `${projectPath}/work`;
  const path = `${workPath}/${workItemId}`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const [project, item, assignments, executions, activity, automations, assignees] =
    await Promise.all([
      getProject(token, organizationId, projectId),
      getWorkItem(token, organizationId, workItemId),
      orUnavailable(listWorkAssignments(token, organizationId, workItemId)),
      orUnavailable(listWorkExecutions(token, organizationId, workItemId)),
      orUnavailable(listWorkActivity(token, organizationId, workItemId)),
      orUnavailable(listAutomations(token, organizationId, projectId)),
      loadAssignees(token, organizationId),
    ]);
  const ref = { organizationId, projectId, workItemId };
  const active = assignments.items.filter((entry) => entry.status === "active");
  const ended = assignments.items.filter((entry) => entry.status === "ended");
  const startsAgents = automations.items.some(
    (automation) =>
      automation.status === "active" &&
      automation.trigger.type === "ergon.work-assigned" &&
      (!automation.trigger.agentId ||
        (item.responsible?.kind === "agent" &&
          automation.trigger.agentId === item.responsible.id)),
  );

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={projectPath} className="underline">
            {project.name}
          </Link>{" "}
          /{" "}
          <Link href={workPath} className="underline">
            Work
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">{item.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <WorkStatusChip status={item.status} />
          {item.blocked ? (
            <span className="text-xs text-red-700 dark:text-red-400">
              Blocked by unfinished work
            </span>
          ) : null}
          <span className="text-xs text-zinc-500">
            {workTypeLabel(item.type)} · {priorityLabel(item.priority)} ·
            {item.needsReview ? " needs a review ·" : ""} created{" "}
            {formatTime(item.createdAt)}
            {item.dueAt ? ` · due ${formatTime(item.dueAt)}` : ""}
          </span>
        </div>
        <p className="text-sm">
          Responsible:{" "}
          <strong>
            {item.responsible
              ? assigneeName(item.responsible, assignees.names)
              : "no one"}
          </strong>
        </p>
        <div className="flex flex-wrap gap-2">
          {workActions(item).map((action) => (
            <ActionButton
              key={action}
              action={transitionWorkItemAction.bind(null, {
                ...ref,
                version: item.version,
                action,
              })}
              label={actionLabel(action)}
              pendingLabel="Saving…"
              confirmText={
                action === "cancel" ? "Cancel this work?" : undefined
              }
              primary={action !== "cancel" && action !== "defer" && action !== "stop"}
            />
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Brief</h2>
        {item.description ? (
          <p className="whitespace-pre-wrap text-sm">{item.description}</p>
        ) : (
          <p className="text-sm text-zinc-500">No description.</p>
        )}
        {item.expectedOutcome ? (
          <div>
            <h3 className="text-sm font-medium">Expected outcome</h3>
            <p className="whitespace-pre-wrap text-sm">{item.expectedOutcome}</p>
          </div>
        ) : null}
        <BriefList title="Requirements" items={item.requirements} />
        <BriefList title="Constraints" items={item.constraints} />
        <BriefList title="Acceptance criteria" items={item.acceptanceCriteria} />
      </section>

      <section id="assignments" className="space-y-3">
        <h2 className="font-medium">Assigned</h2>
        {assignments.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Assignments can&apos;t be shown right now.
          </p>
        ) : active.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No one yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {active.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                <strong>{assigneeName(entry.assignee, assignees.names)}</strong>
                <span className="text-xs text-zinc-500">
                  {entry.assignee.kind === "agent" ? "agent" : "person"} ·{" "}
                  {roleLabel(entry.role)} since {formatTime(entry.startedAt)}
                  {entry.reason ? ` · ${entry.reason}` : ""}
                </span>
                <ActionButton
                  action={endWorkAssignmentAction.bind(null, {
                    ...ref,
                    assignmentId: entry.id,
                  })}
                  label="End"
                  pendingLabel="Ending…"
                  confirmText="End this assignment?"
                />
              </li>
            ))}
          </ul>
        )}
        {isOpen(item) ? (
          <AssignForm
            workItem={ref}
            persons={assignees.persons}
            agents={assignees.agents}
          />
        ) : null}
        {item.responsible?.kind === "agent" && !startsAgents && isOpen(item) ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            No active automation starts this agent on assigned work in this
            project:{" "}
            <Link href={`${projectPath}/automations/new`} className="underline">
              add one
            </Link>{" "}
            (“An agent is made responsible for work”).
          </p>
        ) : null}
        {ended.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
              Earlier assignments ({ended.length})
            </summary>
            <ul className="mt-2 space-y-1">
              {ended.map((entry) => (
                <li key={entry.id}>
                  {assigneeName(entry.assignee, assignees.names)} ·{" "}
                  {roleLabel(entry.role)}, {formatTime(entry.startedAt)} –{" "}
                  {formatTime(entry.endedAt)}
                  {entry.endReason ? ` (${entry.endReason})` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section id="tasks" className="space-y-3">
        <h2 className="font-medium">Tasks</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The tasks agents ran for this work (Hephaestus), newest first.
        </p>
        {executions.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Tasks can&apos;t be shown right now.
          </p>
        ) : executions.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">None yet.</p>
        ) : (
          <ul className="space-y-2">
            {executions.items.map((execution) => (
              <li
                key={execution.id}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                {isTaskStatus(execution.status) ? (
                  <StatusBadge status={execution.status} />
                ) : (
                  <span className="text-xs">{execution.status}</span>
                )}
                <Link
                  href={`${projectPath}/tasks/${execution.taskId}`}
                  className="underline"
                >
                  Task by{" "}
                  {assigneeName(
                    { kind: "agent", id: execution.agentId },
                    assignees.names,
                  )}
                </Link>
                <span className="text-xs text-zinc-500">
                  started {formatTime(execution.startedAt)}
                  {execution.finishedAt
                    ? `, finished ${formatTime(execution.finishedAt)}`
                    : ""}
                  {execution.failureReason
                    ? ` · ${execution.failureReason}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="activity" className="space-y-3">
        <h2 className="font-medium">Activity</h2>
        {activity.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            The record can&apos;t be shown right now.
          </p>
        ) : (
          <ol className="space-y-1 text-sm">
            {activity.items.map((entry) => (
              <li key={entry.id} className="flex gap-3">
                <span className="w-40 shrink-0 text-xs text-zinc-500">
                  {formatTime(entry.createdAt)}
                </span>
                <span>{activitySentence(entry, assignees.names)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
