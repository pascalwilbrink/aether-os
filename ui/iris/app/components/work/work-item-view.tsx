import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";

import {
  ActionButton,
  SectionNav,
} from "@aether-os/harmonia";
import { StatusBadge } from "@/app/components/status-badge";
import {
  getWorkItem,
  listWorkActivity,
  listWorkArtifacts,
  listWorkAssignments,
  listWorkComments,
  listWorkHandoffs,
  listWorkExecutions,
  listWorkItemDependencies,
  listWorkItems,
} from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { listAutomations } from "@/lib/api/kairos";
import { listKnowledgeItems } from "@/lib/api/seshat";
import { formatTime, isTaskStatus } from "@/lib/tasks";
import {
  actionLabel,
  activitySentence,
  actorName,
  artifactHref,
  artifactKindLabel,
  artifactRoleLabel,
  handoffAsk,
  handoffStatusLabel,
  assigneeKindLabel,
  assigneeName,
  executionSummary,
  dependencySides,
  isOpen,
  priorityLabel,
  roleLabel,
  workActions,
  workItemPath,
  workPath,
  workTypeLabel,
  type DependencySide,
  type WorkItem,
  type WorkScope,
} from "@/lib/work";

import {
  decideWorkHandoffAction,
  deleteWorkCommentAction,
  endWorkAssignmentAction,
  removeWorkDependencyAction,
  takeOverWorkAction,
  transitionWorkItemAction,
  unlinkWorkArtifactAction,
} from "./actions";
import { loadAssignees } from "./assignees";
import { WorkStatusChip } from "./status-chip";
import { AssignForm, DependencyForm, NewWorkItemForm } from "./work-forms";
import {
  ArtifactLinkForm,
  CommentForm,
  EditCommentForm,
  HandoffForm,
} from "./work-item-forms";

export function BriefList({
  title,
  items,
}: {
  title: string;
  items: WorkItem["acceptanceCriteria"];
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
            {item.check ? (
              <span className="block text-xs text-zinc-500">
                Checked by{" "}
                <code className="font-mono break-all">
                  {item.check.command}
                </code>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A work item read from another one's page, or null when it can't be read (another project, gone). */
async function readOther(
  token: string,
  organizationId: string,
  workItemId: string,
): Promise<WorkItem | null> {
  try {
    return await getWorkItem(token, organizationId, workItemId);
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** A link to another work item, with its status, in its own scope. */
function WorkLink({ item }: { item: WorkItem | null }) {
  if (!item)
    return <span className="text-zinc-500">Work you can&apos;t see</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <WorkStatusChip status={item.status} />
      <Link href={workItemPath(item)} className="underline">
        {item.title}
      </Link>
    </span>
  );
}

/**
 * A work item: its brief, status and transitions, who is assigned, its
 * parent and children, its dependencies, its tasks and its record. A work
 * item of another scope is opened in its own.
 */
export async function WorkItemView({
  token,
  scope,
  workItemId,
  viewer,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  workItemId: string;
  /** The signed-in person's Pistis `sub`: their own comments can be edited. */
  viewer: string;
  /** What leads to the Work page, e.g. the project. */
  crumbs: { href: string; label: string }[];
}) {
  const { organizationId } = scope;
  const item = await getWorkItem(token, organizationId, workItemId);
  if (item.projectId !== scope.projectId) redirect(workItemPath(item));
  const listPath = workPath(scope);
  const path = `${listPath}/${workItemId}`;
  const projectPath = scope.projectId
    ? `/orgs/${organizationId}/projects/${scope.projectId}`
    : null;
  const [
    assignments,
    executions,
    activity,
    automations,
    assignees,
    children,
    dependencies,
    nearby,
    parent,
    comments,
    artifacts,
    handoffs,
    knowledge,
  ] = await Promise.all([
    orUnavailable(listWorkAssignments(token, organizationId, workItemId)),
    orUnavailable(listWorkExecutions(token, organizationId, workItemId)),
    orUnavailable(listWorkActivity(token, organizationId, workItemId)),
    scope.projectId
      ? orUnavailable(listAutomations(token, organizationId, scope.projectId))
      : Promise.resolve({ items: [], unavailable: false }),
    loadAssignees(token, organizationId),
    orUnavailable(
      listWorkItems(token, organizationId, scope.projectId, {
        parentId: workItemId,
      }),
    ),
    orUnavailable(
      listWorkItemDependencies(token, organizationId, workItemId).then(
        (list) => ({ items: list.items, nextCursor: null }),
      ),
    ),
    orUnavailable(listWorkItems(token, organizationId, scope.projectId)),
    item.parentId
      ? readOther(token, organizationId, item.parentId)
      : Promise.resolve(null),
    orUnavailable(listWorkComments(token, organizationId, workItemId)),
    orUnavailable(
      listWorkArtifacts(token, organizationId, workItemId).then((list) => ({
        items: list.items,
        nextCursor: null,
      })),
    ),
    orUnavailable(listWorkHandoffs(token, organizationId, workItemId)),
    scope.projectId
      ? orUnavailable(
          listKnowledgeItems(token, organizationId, scope.projectId, {
            status: "accepted",
          }),
        ).catch((error) => {
          unstable_rethrow(error);
          return { items: [], unavailable: true };
        })
      : Promise.resolve({ items: [], unavailable: false }),
  ]);
  const ref = { ...scope, workItemId };
  const sides = dependencySides(dependencies.items, workItemId);
  const known = new Map(nearby.items.map((entry) => [entry.id, entry]));
  const missing = [
    ...new Set(
      dependencies.items
        .flatMap((entry) => [entry.fromWorkItemId, entry.toWorkItemId])
        .filter((id) => id !== workItemId && !known.has(id)),
    ),
  ];
  const others = new Map<string, WorkItem | null>(known);
  for (const [id, other] of await Promise.all(
    missing.map(
      async (id) => [id, await readOther(token, organizationId, id)] as const,
    ),
  )) {
    others.set(id, other);
  }
  const related = new Set(
    dependencies.items.flatMap((entry) => [
      entry.fromWorkItemId,
      entry.toWorkItemId,
    ]),
  );
  const candidates = nearby.items
    .filter((entry) => entry.id !== workItemId && !related.has(entry.id))
    .map((entry) => ({ value: entry.id, label: entry.title }));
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
  const waiting = handoffs.items.find((entry) => entry.status === "requested");
  const answered = handoffs.items.filter(
    (entry) => entry.status !== "requested",
  );
  const myPerson = assignees.personOfUser.get(viewer);
  const askable = [
    { label: "People", options: assignees.persons },
    { label: "Teams", options: assignees.teams },
    { label: "Agents", options: assignees.agents },
    { label: "Councils", options: assignees.councils },
  ].filter((group) => group.options.length > 0);
  const dependencyGroup = (title: string, entries: DependencySide[]) =>
    entries.length ? (
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {entries.map(({ dependency, otherId }) => (
            <li
              key={dependency.id}
              className="flex flex-wrap items-center gap-2"
            >
              <WorkLink item={others.get(otherId) ?? null} />
              <ActionButton
                action={removeWorkDependencyAction.bind(null, {
                  ...ref,
                  dependencyId: dependency.id,
                })}
                label="Remove"
                pendingLabel="Removing…"
                confirm="Remove this dependency?"
              />
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {crumbs.map((crumb) => (
            <span key={crumb.href}>
              <Link href={crumb.href} className="underline">
                {crumb.label}
              </Link>{" "}
              /{" "}
            </span>
          ))}
          <Link href={listPath} className="underline">
            Work
          </Link>
          {parent ? (
            <>
              {" "}
              /{" "}
              <Link href={workItemPath(parent)} className="underline">
                {parent.title}
              </Link>
            </>
          ) : null}
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{item.title}</h1>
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
              confirm={
                action === "cancel" ? "Cancel this work?" : undefined
              }
              variant={(action !== "cancel" && action !== "defer" && action !== "stop") ? "primary" : "secondary"}
            />
          ))}
          {item.status !== "cancelled" ? (
            <Link
              href={`${path}/edit`}
              className="rounded-lg border border-zinc-300 px-3.5 py-2 text-sm dark:border-zinc-700"
            >
              Edit
            </Link>
          ) : null}
        </div>
      </div>

      <SectionNav
        label="Work item"
        sections={[
          {
            key: "overview",
            label: "Overview",
            anchors: ["assignments", "handoffs"],
            content: (
              <>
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
                  {assigneeKindLabel(entry.assignee.kind)} ·{" "}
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
                  confirm="End this assignment?"
                />
              </li>
            ))}
          </ul>
        )}
        {isOpen(item) ? (
          <AssignForm
            workItem={ref}
            persons={assignees.persons}
            teams={assignees.teams}
            agents={assignees.agents}
            councils={assignees.councils}
          />
        ) : null}
        {projectPath &&
        item.responsible?.kind === "agent" &&
        !startsAgents &&
        isOpen(item) ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            No active automation starts this agent on assigned work in this
            project:{" "}
            <Link href={`${projectPath}/automations/new`} className="underline">
              add one
            </Link>{" "}
            (“An agent is made responsible for work”).
          </p>
        ) : null}
        {!projectPath && item.responsible?.kind === "agent" && isOpen(item) ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            An agent responsible for work outside a project isn&apos;t started:
            an agent&apos;s task belongs to a project.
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
            <p className="whitespace-pre-wrap text-sm">
              {item.expectedOutcome}
            </p>
          </div>
        ) : null}
        <BriefList title="Requirements" items={item.requirements} />
        <BriefList title="Constraints" items={item.constraints} />
        <BriefList
          title="Acceptance criteria"
          items={item.acceptanceCriteria}
        />
      </section>

      <section id="handoffs" className="space-y-3">
        <h2 className="font-medium">Handoffs</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Asking someone to review the work, help with it, take it on or take it
          over: accepting assigns them.
        </p>
        {handoffs.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Handoffs can&apos;t be shown right now.
          </p>
        ) : waiting ? (
          <div className="space-y-2 rounded-lg border border-amber-300 p-3 text-sm dark:border-amber-800">
            <p>
              <strong>{actorName(waiting.requestedBy, assignees.names)}</strong>{" "}
              asked <strong>{assigneeName(waiting.to, assignees.names)}</strong>{" "}
              to {handoffAsk(waiting.kind)}, {formatTime(waiting.requestedAt)}:{" "}
              {waiting.reason}
            </p>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                action={decideWorkHandoffAction.bind(null, {
                  ...ref,
                  handoffId: waiting.id,
                  decision: "accept",
                })}
                label="Accept"
                pendingLabel="Accepting…"
                variant="primary"
              />
              <ActionButton
                action={decideWorkHandoffAction.bind(null, {
                  ...ref,
                  handoffId: waiting.id,
                  decision: "decline",
                })}
                label="Decline"
                pendingLabel="Declining…"
              />
              <ActionButton
                action={decideWorkHandoffAction.bind(null, {
                  ...ref,
                  handoffId: waiting.id,
                  decision: "cancel",
                })}
                label="Withdraw"
                pendingLabel="Withdrawing…"
                confirm="Withdraw this request?"
              />
            </div>
          </div>
        ) : isOpen(item) ? (
          <div className="space-y-3">
            {myPerson &&
            !(
              item.responsible?.kind === "person" &&
              item.responsible.id === myPerson
            ) ? (
              <ActionButton
                action={takeOverWorkAction.bind(null, {
                  ...ref,
                  personId: myPerson,
                })}
                label="Take it over myself"
                pendingLabel="Taking over…"
                confirm="Become responsible for this work?"
              />
            ) : null}
            <HandoffForm workItem={ref} groups={askable} />
          </div>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The work is closed: nothing to hand off.
          </p>
        )}
        {answered.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
              Earlier requests ({answered.length})
            </summary>
            <ul className="mt-2 space-y-1">
              {answered.map((entry) => (
                <li key={entry.id}>
                  {handoffStatusLabel(entry.status)}:{" "}
                  {assigneeName(entry.to, assignees.names)} to{" "}
                  {handoffAsk(entry.kind)} ({entry.reason}),{" "}
                  {formatTime(entry.requestedAt)}
                  {entry.resolvedBy
                    ? ` · ${actorName(entry.resolvedBy, assignees.names)}, ${formatTime(entry.resolvedAt)}`
                    : ""}
                  {entry.comment ? ` · “${entry.comment}”` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
              </>
            ),
          },
          {
            key: "parts",
            label: "Parts and dependencies",
            anchors: ["children", "dependencies"],
            content: (
              <>
      <section id="children" className="space-y-3">
        <h2 className="font-medium">Parts</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Child work items: this work can&apos;t be done while one is open.
        </p>
        {children.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Its parts can&apos;t be shown right now.
          </p>
        ) : children.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">None.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {children.items.map((child) => (
              <li key={child.id} className="flex flex-wrap items-center gap-2">
                <WorkLink item={child} />
                <span className="text-xs text-zinc-500">
                  {child.responsible
                    ? assigneeName(child.responsible, assignees.names)
                    : "No one responsible"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {isOpen(item) ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
              Add a part
            </summary>
            <div className="mt-3">
              <NewWorkItemForm scope={scope} parentId={workItemId} />
            </div>
          </details>
        ) : null}
      </section>

      <section id="dependencies" className="space-y-3">
        <h2 className="font-medium">Dependencies</h2>
        {dependencies.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Dependencies can&apos;t be shown right now.
          </p>
        ) : dependencies.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">None.</p>
        ) : (
          <div className="space-y-3">
            {dependencyGroup("Waits for", sides.blockedBy)}
            {dependencyGroup("Blocks", sides.blocks)}
            {dependencyGroup("Related", sides.relatesTo)}
          </div>
        )}
        <DependencyForm workItem={ref} candidates={candidates} />
      </section>
              </>
            ),
          },
          {
            key: "results",
            label: "Tasks and results",
            anchors: ["tasks", "artifacts"],
            content: (
              <>
      <section id="tasks" className="space-y-3">
        <h2 className="font-medium">Tasks</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The tasks agents ran for this work (Hephaestus) and the workflow runs
          started for it (Kairos), newest first.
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
                {(() => {
                  const summary = executionSummary(
                    execution,
                    assignees.names,
                    projectPath,
                  );
                  return summary.href ? (
                    <Link href={summary.href} className="underline">
                      {summary.label}
                    </Link>
                  ) : (
                    <span>{summary.label}</span>
                  );
                })()}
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

      <section id="artifacts" className="space-y-3">
        <h2 className="font-medium">Artifacts</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          What the work starts from, produces and refers to. Agents&apos; task
          outputs are linked by themselves.
        </p>
        {artifacts.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Artifacts can&apos;t be shown right now.
          </p>
        ) : artifacts.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">None yet.</p>
        ) : (
          <ul className="space-y-2">
            {artifacts.items.map((link) => {
              const href = artifactHref(link.artifact, projectPath);
              const external = href?.startsWith("https://");
              return (
                <li
                  key={link.id}
                  className="flex flex-wrap items-center gap-2 text-sm"
                >
                  <span className="rounded-full border border-zinc-300 px-2 py-0.5 text-xs dark:border-zinc-700">
                    {artifactRoleLabel(link.role)}
                  </span>
                  {href ? (
                    <a
                      href={href}
                      className="underline"
                      {...(external
                        ? { target: "_blank", rel: "noreferrer noopener" }
                        : {})}
                    >
                      {link.artifact.title}
                    </a>
                  ) : (
                    <span>{link.artifact.title}</span>
                  )}
                  <span className="text-xs text-zinc-500">
                    {artifactKindLabel(link.artifact.kind)}
                    {link.artifact.state
                      ? ` · ${link.artifact.state}`
                      : ""} ·{" "}
                    {link.linkedBy
                      ? actorName(link.linkedBy, assignees.names)
                      : "linked by its task"}
                    , {formatTime(link.linkedAt)}
                  </span>
                  <ActionButton
                    action={unlinkWorkArtifactAction.bind(null, {
                      ...ref,
                      linkId: link.id,
                    })}
                    label="Unlink"
                    pendingLabel="Unlinking…"
                    confirm="Unlink this from the work? The thing itself stays where it is."
                  />
                </li>
              );
            })}
          </ul>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
            Link something
          </summary>
          <div className="mt-3">
            <ArtifactLinkForm
              workItem={ref}
              knowledge={knowledge.items.map((entry) => ({
                value: entry.id,
                label: entry.title,
              }))}
            />
          </div>
        </details>
      </section>
              </>
            ),
          },
          {
            key: "discussion",
            label: "Discussion",
            anchors: ["comments", "activity"],
            content: (
              <>
      <section id="comments" className="space-y-3">
        <h2 className="font-medium">Comments</h2>
        {comments.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Comments can&apos;t be shown right now.
          </p>
        ) : comments.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">None yet.</p>
        ) : (
          <ol className="space-y-3">
            {comments.items.map((comment) => (
              <li
                key={comment.id}
                className="space-y-1 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800"
              >
                <p className="text-xs text-zinc-500">
                  <strong className="text-zinc-800 dark:text-zinc-200">
                    {actorName(comment.author, assignees.names)}
                  </strong>{" "}
                  · {formatTime(comment.createdAt)}
                  {comment.editedAt
                    ? ` · edited ${formatTime(comment.editedAt)}`
                    : ""}
                </p>
                {comment.body === null ? (
                  <p className="italic text-zinc-500">
                    Deleted
                    {comment.deletedBy
                      ? ` by ${actorName(comment.deletedBy, assignees.names)}`
                      : ""}
                    {comment.deletedAt
                      ? `, ${formatTime(comment.deletedAt)}`
                      : ""}
                    .
                  </p>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap">{comment.body}</p>
                    <div className="flex flex-wrap gap-2">
                      {comment.author.subType === "user" &&
                      comment.author.sub === viewer ? (
                        <EditCommentForm
                          workItem={ref}
                          commentId={comment.id}
                          version={comment.version}
                          body={comment.body}
                        />
                      ) : null}
                      <ActionButton
                        action={deleteWorkCommentAction.bind(null, {
                          ...ref,
                          commentId: comment.id,
                          version: comment.version,
                        })}
                        label="Delete"
                        pendingLabel="Deleting…"
                        confirm="Delete this comment? Its text and earlier versions are erased."
                      />
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        <CommentForm workItem={ref} />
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
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
