import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ArtifactContent } from "@/app/components/artifact-view";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { TaskBrief } from "@/app/components/task-brief";
import { StatusBadge } from "@/app/components/status-badge";
import type { Execution, Task } from "@/lib/api";
import { scaffoldLabel, scaffoldSummary } from "@/lib/scaffolds";
import {
  getTask,
  getTaskTreeBudget,
  listArtifacts,
  getMyTaskFeedback,
  listKnowledgeUsed,
  listTaskFeedback,
  listExecutionEvents,
  listExecutions,
} from "@/lib/api/hephaestus";
import {
  getAgent,
  getSkillEvolutionSettings,
  listAgents,
  listSkills,
} from "@/lib/api/agora";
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
  routineSession,
  failureLabel,
  formatCost,
  formatCount,
  formatTime,
  networkLabel,
  knowledgeUsedByExecution,
  taskActions,
} from "@/lib/tasks";

import { setTaskBudgetAction } from "../../actions";
import { ReviewForm } from "../../review-form";
import { TaskFeedbackForm } from "./task-feedback";
import { TurnIntoSkillForm } from "./turn-into-skill";
import { TaskActions } from "../../task-actions";
import {
  CopilotPageContext,
  InlineCopilotSlot,
} from "@/app/components/page-context";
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
  const routine = routineSession(executions.items);
  const viewers = config.traceViewers;
  const ref = { organizationId, projectId, taskId };
  const groups = artifactsByExecution(executions.items, artifacts.items);
  const waiting = toDecide(artifacts.items);
  const who = (sub: string) => (sub === session.sub ? "you" : sub);

  return (
    <div className="space-y-10">
      <CopilotPageContext
        description="The task the person is looking at, with its latest executions and drafts waiting"
        value={taskPageContext(task, executions.items, waiting)}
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
          <h1 className="text-2xl font-semibold">{task.title}</h1>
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
        {routine ? (
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            Runs in Claude Code, on its owner&apos;s routine
            {routine.sessionUrl ? (
              <>
                {": "}
                <a
                  href={routine.sessionUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  open the session
                </a>{" "}
                (execution {routine.executionNumber}, run {routine.round}; only
                its owner can open it)
              </>
            ) : null}
            . Its work counts against the owner&apos;s Claude subscription, not
            Aether-os&apos;s budgets, so the cost below shows only the
            checks&apos; and reviews&apos; model calls.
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
                      : `${config.atlasUrl}/orgs/${organizationId}/models`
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
              Filled into the brief above; the agent sees it marked as data,
              never as instructions.
            </p>
            <ul className="mt-2 space-y-1">
              {task.untrustedInputs.map((input) => (
                <li key={input.name}>
                  <span className="font-mono text-xs">{input.name}</span>{" "}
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
          <Suspense fallback={<p className="text-sm text-zinc-500">Files…</p>}>
            <InputFiles
              token={session.accessToken}
              organizationId={organizationId}
              projectId={projectId}
              fileIds={task.inputFiles.map((file) => file.fileId)}
            />
          </Suspense>
        ) : null}
        {task.spec ? (
          <div className="text-sm">
            <h3 className="font-medium">Spec</h3>
            <p className="text-zinc-600 dark:text-zinc-400">
              It implements “{task.spec.title}” (the artifact{" "}
              <span className="font-mono text-xs">{task.spec.artifactId}</span>,
              as it was when the task was created): its requirements{" "}
              <span className="font-mono text-xs">
                {task.spec.requirementKeys.join(", ")}
              </span>{" "}
              and {task.spec.criterionKeys.length} of its acceptance criteria
              come from it.
            </p>
          </div>
        ) : null}
        {task.inputArtifacts.length > 0 ? (
          <div className="text-sm">
            <h3 className="font-medium">Input artifacts</h3>
            <p className="text-zinc-600 dark:text-zinc-400">
              What the agent starts from: text in its prompt as data, files in
              its sandbox.
            </p>
            <ul className="mt-1 space-y-1">
              {task.inputArtifacts.map((input) =>
                "taskId" in input ? (
                  <li key={`${input.taskId}:${input.deliverableKey ?? ""}`}>
                    {input.deliverableKey ? (
                      <>
                        The deliverable{" "}
                        <span className="font-mono text-xs">
                          {input.deliverableKey}
                        </span>{" "}
                        of
                      </>
                    ) : (
                      "The primary artifact of"
                    )}{" "}
                    <Link
                      className="underline"
                      href={`/orgs/${organizationId}/projects/${projectId}/tasks/${input.taskId}`}
                    >
                      the task it depends on
                    </Link>
                  </li>
                ) : (
                  <li key={input.artifactId}>
                    The artifact{" "}
                    <span className="font-mono text-xs">
                      {input.artifactId}
                    </span>
                  </li>
                ),
              )}
            </ul>
          </div>
        ) : null}
        {task.scaffold ? (
          <div className="text-sm">
            <h3 className="font-medium">Starting point</h3>
            <p className="text-zinc-600 dark:text-zinc-400">
              {scaffoldLabel(task.scaffold)}
              {task.scaffold.path ? `, in ${task.scaffold.path}` : ""}: its
              files are written before the agent runs.
            </p>
            {Object.keys(task.scaffold.parameters).length > 0 ? (
              <pre className="mt-1 overflow-x-auto rounded bg-zinc-100 p-2 text-xs dark:bg-zinc-900">
                {JSON.stringify(task.scaffold.parameters, null, 2)}
              </pre>
            ) : null}
          </div>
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
                <span className="font-mono text-xs">{criterion.key}</span>{" "}
                {criterion.description}{" "}
                <span className="text-xs text-zinc-500">
                  ({criterion.check.type}
                  {criterion.requirementKey
                    ? `, checks ${criterion.requirementKey}`
                    : ""}
                  {criterion.source === "template" ? ", from the template" : ""}
                  {criterion.source === "deliverable"
                    ? ", from a deliverable"
                    : ""}
                  {criterion.source === "spec" ? ", from the spec" : ""})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-4">
        <h2 className="font-medium">Artifacts</h2>
        {task.status === "awaiting_review" && waiting.length > 0 ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Waiting for your decision on{" "}
            {waiting.map((artifact) => `“${artifact.title}”`).join(", ")}.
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
                {execution.attempt > 1 ? ` (attempt ${execution.attempt})` : ""}
              </h3>
              {execution.scaffold ? (
                <details className="text-sm">
                  <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
                    Scaffold: {scaffoldSummary(execution.scaffold)}
                  </summary>
                  <ul className="mt-1 list-inside list-disc font-mono text-xs">
                    {execution.scaffold.written.map((path) => (
                      <li key={`w:${path}`}>{path}</li>
                    ))}
                    {execution.scaffold.replaced.map((path) => (
                      <li key={`r:${path}`}>{path} (replaced)</li>
                    ))}
                    {execution.scaffold.skipped.map((path) => (
                      <li key={`s:${path}`}>{path} (left as it was)</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <WorkspaceNote workspace={execution.workspace} />
              <AgentReviews
                reviews={execution.agentReviews}
                reviewer={reviewer ?? "another agent"}
              />
              {items.map((artifact) => (
                <article
                  key={artifact.id}
                  className={`space-y-2 rounded-lg border p-4 ${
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
                      {decidedWith(artifact, artifacts.items)?.title}”.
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

      <section className="space-y-2">
        <h2 className="font-medium">Executions</h2>
        {executions.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Not started yet.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-normal">#</th>
                <th className="py-1 font-normal">Status</th>
                <th className="py-1 font-normal">Model calls</th>
                <th className="py-1 font-normal">Tokens in / out</th>
                <th className="py-1 font-normal">Cost</th>
                <th className="py-1 font-normal">Network</th>
                <th className="py-1 font-normal">Started</th>
                {viewers.jaegerUrl || viewers.langfuseUrl ? (
                  <th className="py-1 font-normal">Trace</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {executions.items.map((execution) => (
                <tr key={execution.id}>
                  <td className="py-2 pr-2">
                    <Link
                      href={`?execution=${execution.id}#activity`}
                      className="underline"
                      title="Its activity"
                    >
                      {execution.number}
                    </Link>
                  </td>
                  <td className="py-2 pr-2">
                    {execution.status}
                    {execution.error ? (
                      <span className="block text-xs text-red-700 dark:text-red-300">
                        {execution.error}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-2">
                    {formatCount(execution.usage.modelCalls)}
                  </td>
                  <td className="py-2 pr-2">
                    {formatCount(execution.usage.inputTokens)} /{" "}
                    {formatCount(execution.usage.outputTokens)}
                  </td>
                  <td className="py-2 pr-2">
                    {formatCost(execution.usage.costUsd)}
                  </td>
                  <td
                    className="py-2 pr-2"
                    title={
                      execution.sandbox?.allowedHosts.join(", ") || undefined
                    }
                  >
                    {networkLabel(execution)}
                  </td>
                  <td className="py-2 text-zinc-600 dark:text-zinc-400">
                    {formatTime(execution.startedAt)}
                  </td>
                  {viewers.jaegerUrl || viewers.langfuseUrl ? (
                    <td className="py-2 pl-2">
                      {traceLinks(execution.traceId, viewers).map(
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
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {executions.items.length > 0 ? (
        <ActivitySection
          token={token}
          ref_={ref}
          execution={
            executions.items.find((e) => e.id === chosen) ?? executions.items[0]
          }
          path={`${projectPath}/tasks/${taskId}`}
        />
      ) : null}

      <section id="copilot" className="space-y-2">
        <h2 className="font-medium">Ask the copilot</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          About this task: why it failed, what it produced, what to do next.
          It&apos;s the same conversation as the copilot on the project&apos;s
          other pages.
        </p>
        {/* Empty until the copilot renders in it: none without an agent to ask. */}
        <InlineCopilotSlot className="text-sm text-zinc-500 empty:before:content-['No_agent_has_a_published_version_to_ask_yet.']" />
      </section>

      {["succeeded", "failed", "cancelled"].includes(task.status) ? (
        <Suspense fallback={null}>
          <FeedbackSection token={token} ref_={ref} />
        </Suspense>
      ) : null}

      {["succeeded", "failed"].includes(task.status) ? (
        <Suspense fallback={null}>
          <TurnIntoSkillSection
            token={token}
            ref_={ref}
            agentId={task.agentId}
          />
        </Suspense>
      ) : null}

      {executions.items.length > 0 ? (
        <Suspense fallback={null}>
          <KnowledgeUsedSection
            token={token}
            ref_={ref}
            executions={executions.items}
          />
        </Suspense>
      ) : null}

      {refused.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-medium">Blocked hosts</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The sandbox tried to reach these hosts and was refused: they&apos;re
            not among the hosts its agent version may reach. If the agent needs
            one, add it to the allowed hosts of a new version of{" "}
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
                  (execution{numbers.length > 1 ? "s" : ""} {numbers.join(", ")}
                  )
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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

/**
 * Turn into a skill (docs/skill-evolution.md, The extraction task): once
 * skill evolution has a curator, a finished task can be handed to it for
 * an agent's skill. Without one, where to set it up; Agora not answering
 * leaves it out.
 */
async function TurnIntoSkillSection({
  token,
  ref_,
  agentId,
}: {
  token: string;
  ref_: { organizationId: string; projectId: string; taskId: string };
  agentId: string;
}) {
  const loaded = await Promise.all([
    getSkillEvolutionSettings(token, ref_.organizationId),
    listAgents(token, ref_.organizationId),
    listSkills(token, ref_.organizationId, "active"),
  ]).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  if (!loaded) return null;
  const [settings, agents, skills] = loaded;
  const ready = settings.enabled && settings.curatorTemplateId;
  const choices = agents.items
    .filter((agent) => agent.status === "active" && agent.latestVersionId)
    .map((agent) => ({ id: agent.id, name: agent.name }));
  return (
    <section id="turn-into-skill" className="space-y-3">
      <h2 className="font-medium">Turn into a skill</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        The organization&apos;s curator reads this task (its brief, checks,
        artifacts, reviews and ratings) and proposes a skill from it. The
        candidate is evaluated and decided under{" "}
        <Link
          href={`/orgs/${ref_.organizationId}/skill-candidates`}
          className="underline"
        >
          Skill candidates
        </Link>
        .
      </p>
      {!ready ? (
        <p className="text-sm text-zinc-500">
          Skill evolution has no curator yet: an owner or admin sets it up in{" "}
          <a
            href={`${config.atlasUrl}/orgs/${ref_.organizationId}/capabilities/skill-evolution`}
            className="underline"
          >
            Atlas
          </a>
          .
        </p>
      ) : choices.length === 0 ? (
        <p className="text-sm text-zinc-500">
          No agent is active with a published version to take a skill.
        </p>
      ) : (
        <TurnIntoSkillForm
          task={ref_}
          agents={choices}
          skills={skills.items.map((skill) => ({
            id: skill.id,
            name: skill.name,
          }))}
          agentId={
            choices.some((agent) => agent.id === agentId)
              ? agentId
              : choices[0].id
          }
        />
      )}
    </section>
  );
}

/**
 * How people rated the result (docs/outcomes.md, Feedback): their own
 * rating to give or change, and how many found it good or bad. Hephaestus
 * not answering leaves it out.
 */
async function FeedbackSection({
  token,
  ref_,
}: {
  token: string;
  ref_: { organizationId: string; projectId: string; taskId: string };
}) {
  const loaded = await Promise.all([
    getMyTaskFeedback(token, ref_.organizationId, ref_.projectId, ref_.taskId),
    listTaskFeedback(token, ref_.organizationId, ref_.projectId, ref_.taskId),
  ]).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  if (!loaded) return null;
  const [mine, all] = loaded;
  const others = all.items.filter(
    (item) => item.comment && item.id !== mine?.id,
  );
  return (
    <section id="feedback" className="space-y-3">
      <h2 className="font-medium">Was the result good?</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Your rating counts towards how this agent version is doing.
        {all.good + all.bad > 0
          ? ` So far ${all.good} good and ${all.bad} bad.`
          : ""}
      </p>
      <TaskFeedbackForm task={ref_} mine={mine} />
      {others.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer">Others&apos; comments</summary>
          <ul className="mt-1 space-y-1">
            {others.map((item) => (
              <li key={item.id}>
                <span className="text-xs text-zinc-500">
                  {item.rating === "good" ? "Good" : "Bad"} ·{" "}
                  {item.givenBy ?? "Deleted user"}:
                </span>{" "}
                {item.comment}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/**
 * The knowledge each execution used (docs/knowledge.md, Search): what its
 * agent opened, and what only came back in its searches; knowledge pinned on
 * the task is in its brief. Hephaestus not answering leaves it out.
 */
async function KnowledgeUsedSection({
  token,
  ref_,
  executions,
}: {
  token: string;
  ref_: { organizationId: string; projectId: string; taskId: string };
  executions: Execution[];
}) {
  const uses = await listKnowledgeUsed(
    token,
    ref_.organizationId,
    ref_.projectId,
    ref_.taskId,
  ).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  if (!uses) return null;
  const groups = knowledgeUsedByExecution(executions, uses, {
    project: `/orgs/${ref_.organizationId}/projects/${ref_.projectId}`,
    organization: `/orgs/${ref_.organizationId}`,
  });
  if (groups.length === 0) return null;
  const line = (item: (typeof groups)[number]["read"][number]) => (
    <li key={item.key}>
      <Link href={item.href} className="underline">
        {item.label}
      </Link>
      <span className="text-xs text-zinc-500">
        {item.kind ? ` · ${item.kind}` : ""}
        {item.version ? ` · version ${item.version}` : ""}
        {item.uses > 1 ? ` · ${item.uses} times` : ""}
      </span>
    </li>
  );
  return (
    <section id="knowledge-used" className="space-y-3">
      <h2 className="font-medium">Knowledge used</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        What the agent&apos;s knowledge tools gave it, per execution: the
        project&apos;s knowledge and the organization&apos;s concepts.
      </p>
      {groups.map((group) => (
        <div key={group.executionId} className="space-y-1 text-sm">
          <h3 className="text-xs font-medium text-zinc-500">
            Execution {group.number}
          </h3>
          {group.read.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-5">
              {group.read.map(line)}
            </ul>
          ) : (
            <p className="text-zinc-600 dark:text-zinc-400">
              It opened nothing.
            </p>
          )}
          {group.found.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">
                Also found in its searches ({group.found.length})
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {group.found.map(line)}
              </ul>
            </details>
          ) : null}
        </div>
      ))}
    </section>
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

/**
 * Whether an execution started from the workspace an earlier one kept, and
 * whether it kept its own while the task waited (docs/tasks.md, Sandboxes
 * across long waits).
 */
function WorkspaceNote({
  workspace,
}: {
  workspace: {
    restoredFrom: string | null;
    kept: { sizeBytes: number } | null;
    notKept: string | null;
  };
}) {
  const notes = [
    workspace.restoredFrom
      ? "Started from the workspace the execution before it kept."
      : null,
    workspace.kept
      ? `Kept its workspace while the task waits (${formatBytes(workspace.kept.sizeBytes)}).`
      : null,
    workspace.notKept ? `Kept no workspace: ${workspace.notKept}.` : null,
  ].filter((note): note is string => note !== null);
  if (notes.length === 0) return null;
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      {notes.join(" ")}
    </p>
  );
}
