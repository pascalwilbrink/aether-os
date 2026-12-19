import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { DataTable, SectionNav } from "@aether-os/harmonia";
import { ArtifactContent } from "@/app/components/artifact-view";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { TaskBrief } from "@/app/components/task-brief";
import { StatusBadge } from "@/app/components/status-badge";
import type { Execution, Task } from "@/lib/api";
import {
  getTask,
  getTaskTreeBudget,
  listArtifacts,
  listExecutionEvents,
  listExecutions,
} from "@/lib/api/hephaestus";
import { getAgent } from "@/lib/api/agora";
import { getFile } from "@/lib/api/loculus";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { pausedMessage } from "@/lib/budgets";
import { config } from "@/lib/config";
import { downloadHref, formatBytes } from "@/lib/files";
import { taskPageContext } from "@/lib/copilot";
import { originLabel } from "@/lib/plans";
import { traceLinks } from "@/lib/traces";
import {
  artifactsByExecution,
  decidedWith,
  toDecide,
  blockedHosts,
  failureLabel,
  formatCost,
  formatCount,
  formatTime,
  networkLabel,
  taskActions,
} from "@/lib/tasks";

import { setTaskBudgetAction } from "../../actions";
import { ReviewForm } from "../../review-form";
import { TaskActions } from "../../task-actions";
import { CopilotPageContext } from "@/app/components/page-context";
import { AgentReviews } from "./agent-reviews";
import { ActivityTimeline } from "./activity-timeline";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/tasks/[taskId]">;

/** A task: what it was asked, how its runs went, what it produced, and its drafts to review. */
export default function TaskPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <TaskView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function TaskView({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, projectId, taskId } = await params;
  const { execution: chosen } = await searchParams;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const session = await requireOrganization(
    organizationId,
    `${projectPath}/tasks/${taskId}`,
  );
  const token = session.accessToken;
  const [project, task, executions, artifacts, budget] = await Promise.all([
    getProject(token, organizationId, projectId),
    getTask(token, organizationId, projectId, taskId),
    listExecutions(token, organizationId, projectId, taskId),
    listArtifacts(token, organizationId, projectId, taskId),
    getTaskTreeBudget(token, organizationId, projectId, taskId),
  ]);
  const reviewAgentId = task.review.agent?.agentId;
  // Only its name: the page works without it.
  const reviewer = reviewAgentId
    ? await getAgent(token, organizationId, reviewAgentId).then(
        (agent) => agent.name,
        (error: unknown) => {
          unstable_rethrow(error);
          return null;
        },
      )
    : null;
  const actions = taskActions(task);
  const refused = blockedHosts(executions.items);
  const viewers = config.traceViewers;
  const ref = { organizationId, projectId, taskId };
  const groups = artifactsByExecution(executions.items, artifacts.items);
  const waiting = toDecide(artifacts.items);
  // What the person most likely came for.
  const openSection =
    groups.length > 0
      ? "results"
      : executions.items.length > 0
        ? "runs"
        : "brief";
  const who = (sub: string) => (sub === session.sub ? "you" : sub);

  return (
    <div className="space-y-10">
      <CopilotPageContext
        description="The task the person is looking at, with its latest executions"
        value={taskPageContext(task, executions.items)}
      />
      <div className="space-y-2">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={projectPath} className="underline">
            {project.name}
          </Link>
          {task.parentTaskId ? (
            <>
              {" · "}
              <Link
                href={`${projectPath}/tasks/${task.parentTaskId}`}
                className="underline"
              >
                Parent task
              </Link>
            </>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{task.title}</h1>
          <StatusBadge status={task.status} />
        </div>
        {task.origin ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {originLabel(task.origin, who)}{" "}
            {task.origin.kind === "council-plan" ? (
              <Link
                href={`${projectPath}/sessions/${task.origin.sessionId}`}
                className="underline"
              >
                Open the session
              </Link>
            ) : null}
          </p>
        ) : null}
        {task.failureReason ? (
          <p className="text-sm text-red-700 dark:text-red-300">
            {failureLabel(task.failureReason)}
          </p>
        ) : null}
        {task.status === "paused" && task.pausedFor ? (
          <p
            role="status"
            className="text-sm text-amber-700 dark:text-amber-300"
          >
            {pausedMessage(task.pausedFor)}{" "}
            {task.pausedFor === "task_tree" ? (
              <a href="#budget" className="underline">
                Raise it
              </a>
            ) : (
              <Link
                href={
                  task.pausedFor === "project"
                    ? `${projectPath}/settings#budget`
                    : task.pausedFor === "agent"
                      ? `/orgs/${organizationId}/agents/${task.agentId}#budget`
                      : `/orgs/${organizationId}/budget`
                }
                className="underline"
              >
                See the budget
              </Link>
            )}
          </p>
        ) : null}
        <TaskActions task={ref} cancel={actions.cancel} retry={actions.retry} />
      </div>

      <SectionNav
        label="Task"
        initial={openSection}
        sections={[
          {
            key: "brief",
            label: "Brief",
            content: (
              <>
                <section className="space-y-2">
                  <h2 className="font-medium">Brief</h2>
                  <TaskBrief
                    description={task.description}
                    expectedOutcome={task.expectedOutcome}
                    requirements={task.requirements}
                    constraints={task.constraints}
                    deliverables={task.deliverables}
                  />
                  {task.untrustedInputs.length > 0 ? (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
                      <p className="font-medium text-amber-900 dark:text-amber-200">
                        Text from outside
                      </p>
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        Filled into the brief above; the agent sees it marked as
                        data, never as instructions.
                      </p>
                      <ul className="mt-2 space-y-1">
                        {task.untrustedInputs.map((input) => (
                          <li key={input.name}>
                            <span className="font-mono text-xs">
                              {input.name}
                            </span>{" "}
                            <span className="text-zinc-600 dark:text-zinc-400">
                              from {input.source}
                            </span>
                            : {input.value}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {task.inputFiles.length > 0 ? (
                    <Suspense
                      fallback={<p className="text-sm text-zinc-500">Files…</p>}
                    >
                      <InputFiles
                        token={session.accessToken}
                        organizationId={organizationId}
                        projectId={projectId}
                        fileIds={task.inputFiles.map((file) => file.fileId)}
                      />
                    </Suspense>
                  ) : null}
                  {task.context.length > 0 ? (
                    <PinnedKnowledge
                      context={task.context}
                      knowledgePath={`/orgs/${organizationId}/projects/${projectId}/knowledge`}
                    />
                  ) : null}
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                    <Fact label="Attempt">{task.attempt}</Fact>
                    <Fact label="Review round">{task.reviewRound}</Fact>
                    <Fact label="Created">{formatTime(task.createdAt)}</Fact>
                    <Fact label="Finished">{formatTime(task.finishedAt)}</Fact>
                    {task.taskTemplateId ? (
                      <Fact label="Template">
                        <Link
                          href={`${projectPath}/templates/${task.taskTemplateId}`}
                          className="underline"
                        >
                          v{task.taskTemplateVersion}
                        </Link>
                      </Fact>
                    ) : null}
                    {task.review.artifactKinds.length > 0 ? (
                      <Fact label="Needs approval">
                        {task.review.artifactKinds.includes("*")
                          ? "everything"
                          : task.review.artifactKinds.join(", ")}
                      </Fact>
                    ) : null}
                  </dl>
                </section>

                {task.acceptanceCriteria.length > 0 ? (
                  <section className="space-y-2">
                    <h2 className="font-medium">Acceptance criteria</h2>
                    <ul className="list-inside list-disc text-sm">
                      {task.acceptanceCriteria.map((criterion) => (
                        <li key={criterion.key}>
                          <span className="font-mono text-xs">
                            {criterion.key}
                          </span>{" "}
                          {criterion.description}{" "}
                          <span className="text-xs text-zinc-500">
                            ({criterion.check.type}
                            {criterion.requirementKey
                              ? `, checks ${criterion.requirementKey}`
                              : ""}
                            {criterion.source === "template"
                              ? ", from the template"
                              : ""}
                            {criterion.source === "deliverable"
                              ? ", from a deliverable"
                              : ""}
                            )
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            ),
          },
          {
            key: "results",
            label: "Results",
            content: (
              <>
                <section className="space-y-4">
                  <h2 className="font-medium">Artifacts</h2>
                  {task.status === "awaiting_review" && waiting.length > 0 ? (
                    <p className="text-sm text-amber-700 dark:text-amber-300">
                      Waiting for your decision on{" "}
                      {waiting
                        .map((artifact) => `“${artifact.title}”`)
                        .join(", ")}
                      .
                    </p>
                  ) : null}
                  {groups.length === 0 ? (
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      Nothing yet.
                    </p>
                  ) : (
                    groups.map(({ execution, items }) => (
                      <div key={execution.id} className="space-y-3">
                        <h3 className="text-sm text-zinc-500">
                          Execution {execution.number}
                          {execution.attempt > 1
                            ? ` (attempt ${execution.attempt})`
                            : ""}
                        </h3>
                        <AgentReviews
                          // A Hephaestus from before agent reviews doesn't send them.
                          reviews={execution.agentReviews ?? []}
                          reviewer={reviewer ?? "another agent"}
                        />
                        {items.map((artifact) => (
                          <article
                            key={artifact.id}
                            className={`space-y-3 rounded-2xl border bg-white p-6 dark:bg-panel ${
                              artifact.status === "draft"
                                ? "border-amber-300 dark:border-amber-700"
                                : "border-zinc-200 dark:border-zinc-800"
                            }`}
                          >
                            <header className="flex flex-wrap items-baseline gap-2">
                              <h4 className="font-medium">
                                {artifact.kind === "verification"
                                  ? "Acceptance criteria checked"
                                  : artifact.title}
                              </h4>
                              <span className="text-xs text-zinc-500">
                                {artifact.kind === "verification"
                                  ? `round ${artifact.round}`
                                  : artifact.kind}{" "}
                                · {artifact.status.replace("_", " ")}
                                {artifact.primary ? " · primary" : ""}
                                {artifact.revisionOf ? " · revision" : ""}
                                {artifact.deliverableKey
                                  ? ` · deliverable ${artifact.deliverableKey}`
                                  : ""}
                              </span>
                            </header>
                            <ArtifactContent artifact={artifact} />
                            {artifact.review ? (
                              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                                {artifact.review.decision.replace("_", " ")} by{" "}
                                {who(artifact.review.decidedBy)}
                                {artifact.review.comments.length > 0
                                  ? `: ${artifact.review.comments.map((comment) => comment.body).join(" · ")}`
                                  : ""}
                              </p>
                            ) : null}
                            {artifact.status !== "draft" ? null : decidedWith(
                                artifact,
                                artifacts.items,
                              ) ? (
                              <p className="text-sm text-amber-700 dark:text-amber-300">
                                Decided together with “
                                {decidedWith(artifact, artifacts.items)?.title}
                                ”.
                              </p>
                            ) : (
                              <ReviewForm
                                artifact={{ ...ref, artifactId: artifact.id }}
                              />
                            )}
                          </article>
                        ))}
                      </div>
                    ))
                  )}
                </section>
              </>
            ),
          },
          {
            key: "runs",
            label: "Runs",
            anchors: ["activity"],
            content: (
              <>
                <section className="space-y-2">
                  <h2 className="font-medium">Executions</h2>
                  <DataTable
                    minWidth={720}
                    rows={executions.items}
                    rowKey={(execution) => execution.id}
                    empty="Not started yet."
                    columns={[
                      {
                        key: "number",
                        label: "Run",
                        cell: (execution) => (
                          <Link
                            href={`?execution=${execution.id}#activity`}
                            className="underline"
                            title="Its activity"
                          >
                            {execution.number}
                          </Link>
                        ),
                      },
                      {
                        key: "status",
                        label: "Status",
                        cell: (execution) => (
                          <>
                            {execution.status}
                            {execution.error ? (
                              <span className="block text-xs text-red-700 dark:text-red-300">
                                {execution.error}
                              </span>
                            ) : null}
                          </>
                        ),
                      },
                      {
                        key: "calls",
                        label: "Calls",
                        hint: () => "Model calls",
                        right: true,
                        cell: (execution) =>
                          formatCount(execution.usage.modelCalls),
                      },
                      {
                        key: "tokens",
                        label: "Tokens",
              nowrap: true,
                        hint: () => "In / out",
                        right: true,
                        cell: (execution) =>
                          `${formatCount(execution.usage.inputTokens)} / ${formatCount(execution.usage.outputTokens)}`,
                      },
                      {
                        key: "cost",
                        label: "Cost",
                        right: true,
                        cell: (execution) =>
                          formatCost(execution.usage.costUsd),
                      },
                      {
                        key: "network",
                        label: "Network",
                        hint: (execution) =>
                          execution.sandbox?.allowedHosts.join(", ") ||
                          undefined,
                        cell: (execution) => networkLabel(execution),
                      },
                      {
                        key: "started",
                        label: "Started",
              nowrap: true,
                        cell: (execution) => formatTime(execution.startedAt),
                      },
                      ...(viewers.jaegerUrl || viewers.langfuseUrl
                        ? [
                            {
                              key: "trace",
                              label: "Trace",
                              cell: (
                                execution: (typeof executions.items)[number],
                              ) =>
                                traceLinks(execution.traceId, viewers).map(
                                  (link, index) => (
                                    <span key={link.label}>
                                      {index > 0 ? " · " : null}
                                      <a
                                        href={link.href}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="underline"
                                      >
                                        {link.label}
                                      </a>
                                    </span>
                                  ),
                                ),
                            },
                          ]
                        : []),
                    ]}
                  />
                </section>

                {executions.items.length > 0 ? (
                  <ActivitySection
                    token={token}
                    ref_={ref}
                    execution={
                      executions.items.find((e) => e.id === chosen) ??
                      executions.items[0]
                    }
                    path={`${projectPath}/tasks/${taskId}`}
                  />
                ) : null}

                {refused.length > 0 ? (
                  <section className="space-y-2">
                    <h2 className="font-medium">Blocked hosts</h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      The sandbox tried to reach these hosts and was refused:
                      they&apos;re not among the hosts its agent version may
                      reach. If the agent needs one, add it to the allowed hosts
                      of a new version of{" "}
                      <Link
                        href={`/orgs/${organizationId}/agents/${task.agentId}`}
                        className="underline"
                      >
                        the agent
                      </Link>
                      .
                    </p>
                    <ul className="space-y-1 text-sm">
                      {refused.map(({ host, executions: numbers }) => (
                        <li key={host}>
                          <code className="font-mono">{host}</code>{" "}
                          <span className="text-zinc-500">
                            (execution{numbers.length > 1 ? "s" : ""}{" "}
                            {numbers.join(", ")})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            ),
          },
          {
            key: "budget",
            label: "Budget",
            content: (
              <>
                <section id="budget" className="space-y-3">
                  <div>
                    <h2 className="font-medium">Budget</h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      {task.parentTaskId
                        ? "This task's tree (its top-level task and every subtask) shares one budget."
                        : "This task and its subtasks share one budget for their model calls."}
                    </p>
                  </div>
                  <BudgetMeter budget={budget} />
                  <BudgetForm
                    budget={budget}
                    action={setTaskBudgetAction.bind(null, ref)}
                  />
                </section>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * One execution's activity (docs/tasks.md, Activity): what's there now,
 * then followed live while it runs. The latest execution's, or the one
 * chosen in the table (`?execution=`).
 */
function ActivitySection({
  token,
  ref_,
  execution,
  path,
}: {
  token: string;
  ref_: { organizationId: string; projectId: string; taskId: string };
  execution: Execution;
  path: string;
}) {
  return (
    <section id="activity" className="space-y-2">
      <h2 className="font-medium">Activity: execution {execution.number}</h2>
      <Suspense
        fallback={
          <p className="text-sm text-zinc-500">Loading its activity…</p>
        }
      >
        <ActivityLoader
          token={token}
          ref_={ref_}
          execution={execution}
          path={path}
        />
      </Suspense>
    </section>
  );
}

async function ActivityLoader({
  token,
  ref_,
  execution,
  path,
}: {
  token: string;
  ref_: { organizationId: string; projectId: string; taskId: string };
  execution: Execution;
  path: string;
}) {
  let initial;
  try {
    initial = await listExecutionEvents(
      token,
      ref_.organizationId,
      ref_.projectId,
      ref_.taskId,
      execution.id,
    );
  } catch (error) {
    unstable_rethrow(error);
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Its activity can&apos;t be read right now.
      </p>
    );
  }
  return (
    <ActivityTimeline
      key={execution.id}
      url={`${path}/executions/${execution.id}/events`}
      initial={initial}
    />
  );
}

/** The knowledge pinned on the task: the versions its runs get, linked to each item. */
function PinnedKnowledge({
  context,
  knowledgePath,
}: {
  context: Task["context"];
  knowledgePath: string;
}) {
  return (
    <div className="text-sm">
      <p className="text-zinc-600 dark:text-zinc-400">
        Knowledge pinned on it (every run gets these versions):
      </p>
      <ul className="mt-1 space-y-1">
        {context.map((item) => (
          <li key={item.itemId} className="flex flex-wrap items-baseline gap-2">
            <Link
              href={`${knowledgePath}/${item.itemId}`}
              className="underline"
            >
              {item.title}
            </Link>
            <span className="text-zinc-500">
              {item.type} · version {item.version}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The files the task started from (Loculus), each with a download link. */
async function InputFiles({
  token,
  organizationId,
  projectId,
  fileIds,
}: {
  token: string;
  organizationId: string;
  projectId: string;
  fileIds: string[];
}) {
  const files = await Promise.allSettled(
    fileIds.map((fileId) => getFile(token, organizationId, projectId, fileId)),
  );
  return (
    <div className="text-sm">
      <p className="text-zinc-600 dark:text-zinc-400">
        Files it starts from, in /workspace/inputs:
      </p>
      <ul className="mt-1 space-y-1">
        {files.map((result, index) => (
          <li
            key={fileIds[index]}
            className="flex flex-wrap items-center gap-2"
          >
            {result.status === "fulfilled" ? (
              <>
                <a
                  href={downloadHref(
                    organizationId,
                    projectId,
                    result.value.id,
                  )}
                  className="font-mono underline"
                >
                  {result.value.fileName}
                </a>
                <span className="text-zinc-500">
                  {result.value.contentType} ·{" "}
                  {formatBytes(result.value.sizeBytes)}
                </span>
              </>
            ) : (
              <span className="text-zinc-500">
                A file that can&apos;t be found ({fileIds[index]})
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
