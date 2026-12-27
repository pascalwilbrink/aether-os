import { Suspense } from "react";

import {
  AlertIcon,
  CheckCircleIcon,
  ClipboardCheckIcon,
  PulseIcon,
} from "@aether-os/design";

import { listAgents } from "@/lib/api/agora";
import { listRecentTasks } from "@/lib/api/hephaestus";
import { listRecentWorkflowRuns, listWorkflows } from "@/lib/api/kairos";
import { listOrganizationUsers, listServiceAccounts } from "@/lib/api/pistis";
import { listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  executionAttention,
  executions,
  TASK_STATUS,
  uniqueTasks,
  type TaskRow,
} from "@/lib/executions";
import { orgPath, orNull } from "@/lib/pages";

import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
  shortDate,
} from "../../../components/detail";
import {
  Attention,
  Cell,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  Unavailable,
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/executions">;

/**
 * What's going on across the organization's active projects: Hephaestus's
 * tasks and Kairos's workflow runs, what waits on a person (results to
 * review, tasks paused on a budget) and the week's failures. Read only:
 * followed, reviewed, cancelled and retried in Iris.
 */
export default function ExecutionsPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the executions" />}>
      <Content params={params} />
    </Suspense>
  );
}

/** Kairos's running workflow runs, with the workflows' names; null when Kairos doesn't answer. */
async function loadRuns(
  token: string,
  organizationId: string,
  projectIds: string[],
) {
  const workflows = (
    await Promise.all(
      projectIds.map((id) => listWorkflows(token, organizationId, id)),
    )
  ).flat();
  const runs = await Promise.all(
    workflows.map((w) =>
      listRecentWorkflowRuns(token, organizationId, w.projectId, w.id, {
        status: "running",
        limit: 100,
      }),
    ),
  );
  return { workflows, runs: runs.flat() };
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/executions"),
  );
  const projects = await listProjects(token, organizationId);
  const active = projects.filter((project) => project.status === "active");
  const [agents, users, accounts, kairos, taskLists] = await Promise.all([
    orNull(listAgents(token, organizationId)),
    orNull(listOrganizationUsers(token, organizationId)),
    orNull(listServiceAccounts(token, organizationId)),
    orNull(
      loadRuns(
        token,
        organizationId,
        active.map((p) => p.id),
      ),
    ),
    // Hephaestus is this page's source: if it doesn't answer, the error page says so.
    // The newest tasks, and those waiting on a person however old they are.
    Promise.all(
      active.flatMap((p) => [
        listRecentTasks(token, organizationId, p.id),
        listRecentTasks(token, organizationId, p.id, {
          status: "awaiting_review",
        }),
        listRecentTasks(token, organizationId, p.id, { status: "paused" }),
      ]),
    ),
  ]);
  const principals = new Map<string, string>();
  for (const user of users ?? []) principals.set(user.id, user.displayName);
  for (const account of accounts ?? [])
    principals.set(account.id, account.name);
  const now = new Date();
  const found = executions(
    uniqueTasks(taskLists),
    kairos?.runs ?? [],
    {
      projects: new Map(projects.map((p) => [p.id, p.name])),
      agents: new Map((agents ?? []).map((a) => [a.id, a.name])),
      principals,
      workflows: new Map(
        (kairos?.workflows ?? []).map((w) => [
          w.id,
          { name: w.name, projectId: w.projectId },
        ]),
      ),
    },
    now,
  );
  const project = (projectId: string) =>
    `${config.irisUrl}/orgs/${organizationId}/projects/${projectId}`;
  const taskLink = (task: TaskRow) =>
    `${project(task.project.id)}/tasks/${task.id}`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Automation"
        title="Executions"
        description="What the organization's agents are doing in every active project: Hephaestus's tasks and Kairos's workflow runs, what waits on a person, and what failed this week. Tasks are followed, reviewed, cancelled and retried in Iris."
      />

      <StatTiles
        stats={[
          {
            label: "Going on",
            value: String(found.going.length + found.runs.length),
            title: "Top-level tasks and workflow runs not finished",
            Icon: PulseIcon,
          },
          {
            label: "Waiting on a person",
            value: String(found.needsPerson.length),
            title: "Results to review and tasks paused on a budget",
            Icon: ClipboardCheckIcon,
          },
          {
            label: "Succeeded this week",
            value: String(found.succeededThisWeek),
            Icon: CheckCircleIcon,
          },
          {
            label: "Failed this week",
            value: String(found.failed.length),
            Icon: AlertIcon,
          },
        ]}
      />

      <Attention items={executionAttention(found, now)} />
      {kairos === null ? (
        <Unavailable>
          Kairos can&apos;t be reached right now, so workflow runs aren&apos;t
          shown.
        </Unavailable>
      ) : null}
      {agents === null || users === null || accounts === null ? (
        <Unavailable>
          Agora or Pistis can&apos;t be reached right now, so some agents and
          people aren&apos;t named.
        </Unavailable>
      ) : null}

      <Panel
        title={`Waiting on a person (${found.needsPerson.length})`}
        description="Results someone with task:approve in the project must review, and tasks paused until a budget has room, longest waiting first."
      >
        {found.needsPerson.length === 0 ? (
          <Empty>Nothing waits on anyone.</Empty>
        ) : (
          <Table
            headings={["Task", "Project", "Agent", "Waiting for", "Since"]}
          >
            {found.needsPerson.map((task) => (
              <tr key={task.id}>
                <Cell>
                  <OutLink href={taskLink(task)}>{task.title}</OutLink>
                  {task.subtask ? (
                    <span className="mt-1 block text-xs text-zinc-500">
                      A subtask
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>{task.project.name}</Cell>
                <Cell muted>{task.agent}</Cell>
                <Cell>
                  <ToneChip tone={TASK_STATUS[task.status].tone}>
                    {task.status === "paused" ? "A budget" : "A review"}
                  </ToneChip>
                  {task.pausedFor ? (
                    <span className="mt-1 block text-xs text-zinc-500">
                      {task.pausedFor}
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>{shortDate(task.since)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title={`Going on (${found.going.length + found.runs.length})`}
        description="Top-level tasks not finished, with their subtasks going on, and workflow runs, longest going first."
      >
        {found.going.length + found.runs.length === 0 ? (
          <Empty>Nothing is going on right now.</Empty>
        ) : (
          <Table
            headings={[
              "What",
              "Project",
              "Agent or step",
              "Started by",
              "State",
              "Started",
            ]}
          >
            {found.going.map((task) => (
              <tr key={task.id}>
                <Cell>
                  <OutLink href={taskLink(task)}>{task.title}</OutLink>
                  <span className="mt-1 block text-xs text-zinc-500">
                    {[
                      "Task",
                      task.activeSubtasks
                        ? `${task.activeSubtasks} ${task.activeSubtasks === 1 ? "subtask" : "subtasks"} going on`
                        : null,
                      task.forWork ? "for a work item" : null,
                      task.attempt > 1 ? `attempt ${task.attempt}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Cell>
                <Cell muted>{task.project.name}</Cell>
                <Cell muted>{task.agent}</Cell>
                <Cell muted>{task.startedBy}</Cell>
                <Cell>
                  <ToneChip tone={TASK_STATUS[task.status].tone}>
                    {TASK_STATUS[task.status].label}
                  </ToneChip>
                </Cell>
                <Cell muted>{shortDate(task.createdAt)}</Cell>
              </tr>
            ))}
            {found.runs.map((run) => (
              <tr key={run.id}>
                <Cell>
                  <OutLink
                    href={`${project(run.project.id)}/workflows/${run.workflowId}/runs/${run.id}`}
                  >
                    {run.workflow}
                  </OutLink>
                  <span className="mt-1 block text-xs text-zinc-500">
                    Workflow run · version {run.version}
                  </span>
                </Cell>
                <Cell muted>{run.project.name}</Cell>
                <Cell>
                  {run.step ? <code className="text-xs">{run.step}</code> : "—"}
                </Cell>
                <Cell muted>
                  {run.byAutomation ? "An automation" : "Someone, by hand"}
                </Cell>
                <Cell>
                  <ToneChip tone="info">Running</ToneChip>
                </Cell>
                <Cell muted>{shortDate(run.since)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title={`Failed this week (${found.failed.length})`}
        description="Top-level tasks that failed in the last 7 days, newest first. A subtask's failure goes to its task, which revises its plan or fails."
      >
        {found.failed.length === 0 ? (
          <Empty>No task failed this week.</Empty>
        ) : (
          <Table headings={["Task", "Project", "Agent", "Why", "Failed"]}>
            {found.failed.map((task) => (
              <tr key={task.id}>
                <Cell>
                  <OutLink href={taskLink(task)}>{task.title}</OutLink>
                  {task.attempt > 1 ? (
                    <span className="mt-1 block text-xs text-zinc-500">
                      Attempt {task.attempt}
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>{task.project.name}</Cell>
                <Cell muted>{task.agent}</Cell>
                <Cell>{task.failure ?? "—"}</Cell>
                <Cell muted>{shortDate(task.since)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <p className="text-sm text-zinc-500">
        Counted from each project&apos;s newest 100 tasks, plus every task
        waiting for a review or paused.
      </p>
    </div>
  );
}
