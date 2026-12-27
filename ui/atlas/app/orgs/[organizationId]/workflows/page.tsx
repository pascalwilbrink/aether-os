import { Suspense } from "react";

import {
  ClipboardCheckIcon,
  PulseIcon,
  ShieldCheckIcon,
  WorkflowIcon,
} from "@aether-os/design";

import {
  listRecentWorkflowRuns,
  listRecentWorkflowVersions,
  listWorkflows,
} from "@/lib/api/kairos";
import { listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { orgPath } from "@/lib/pages";
import {
  approvalsWaiting,
  RUN_STATUS,
  stepSummary,
  workflowAttention,
  workflowRows,
  workflowState,
  workflowTotals,
  type WorkflowData,
} from "@/lib/workflows";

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
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/workflows">;

/**
 * Every active project's workflows (Kairos): what's published and its steps,
 * drafts waiting, runs going on and waiting for an approval, the last run and
 * what needs attention. Read only: written, published, started and decided in
 * Iris.
 */
export default function WorkflowsPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the workflows" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/workflows"),
  );
  const projects = (await listProjects(token, organizationId)).filter(
    (project) => project.status === "active",
  );
  // Kairos is this page's source: if it doesn't answer, the error page says so.
  const workflows = (
    await Promise.all(
      projects.map((project) =>
        listWorkflows(token, organizationId, project.id),
      ),
    )
  ).flat();
  const data = await Promise.all(
    workflows.map(async (workflow) => {
      const [versions, recent, running] = await Promise.all([
        listRecentWorkflowVersions(
          token,
          organizationId,
          workflow.projectId,
          workflow.id,
        ),
        listRecentWorkflowRuns(
          token,
          organizationId,
          workflow.projectId,
          workflow.id,
        ),
        listRecentWorkflowRuns(
          token,
          organizationId,
          workflow.projectId,
          workflow.id,
          {
            status: "running",
            limit: 100,
          },
        ),
      ]);
      return [workflow.id, { versions, recent, running }] as [
        string,
        WorkflowData,
      ];
    }),
  );
  const now = new Date();
  const rows = workflowRows(
    workflows,
    new Map(data),
    new Map(projects.map((project) => [project.id, project.name])),
    now,
  );
  const totals = workflowTotals(rows);
  const approvals = approvalsWaiting(rows);
  const iris = (projectId: string) =>
    `${config.irisUrl}/orgs/${organizationId}/projects/${projectId}/workflows`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Automation"
        title="Workflows"
        count={totals.workflows}
        description="Kairos's workflows in every active project: steps that run agents' tasks, wait for events and people's approvals, and move work along. Automations start their published version, people start them by hand. They're written, published and started in Iris, where approvals are decided too."
      />

      <StatTiles
        stats={[
          {
            label: "Workflows",
            value: String(totals.workflows),
            Icon: WorkflowIcon,
          },
          {
            label: "Published",
            value: String(totals.published),
            title: "Active workflows with a published version",
            Icon: ShieldCheckIcon,
          },
          {
            label: "Runs going on",
            value: String(totals.running),
            Icon: PulseIcon,
          },
          {
            label: "Waiting for an approval",
            value: String(totals.approvals),
            Icon: ClipboardCheckIcon,
          },
        ]}
      />

      <Attention items={workflowAttention(rows, now)} />

      {approvals.length > 0 ? (
        <Panel
          title={`Waiting for an approval (${approvals.length})`}
          description="Runs stopped at an approval step until someone with task:approve in the project decides, longest waiting first."
        >
          <Table headings={["Workflow", "Project", "Step", "Waiting since"]}>
            {approvals.map(({ workflow, run }) => (
              <tr key={run.id}>
                <Cell>
                  <OutLink
                    href={`${iris(workflow.project.id)}/${workflow.id}/runs/${run.id}`}
                  >
                    {workflow.name}
                  </OutLink>
                  <span className="mt-1 block text-xs text-zinc-500">
                    Version {run.versionNumber}
                  </span>
                </Cell>
                <Cell muted>{workflow.project.name}</Cell>
                <Cell>
                  <code className="text-xs">{run.stepKey}</code>
                </Cell>
                <Cell muted>{shortDate(run.since)}</Cell>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}

      {rows.length === 0 ? (
        <Panel title="No workflows yet">
          <Empty>
            None of the active projects has a workflow. Write one on a
            project&apos;s Workflows page in Iris.
          </Empty>
        </Panel>
      ) : (
        <Panel
          title={`Every workflow (${rows.length})`}
          description="Runs are counted from each workflow's newest 25; failures from the last week."
        >
          <Table
            headings={[
              "Workflow",
              "Project",
              "State",
              "Steps",
              "Runs",
              "Last run",
            ]}
          >
            {rows.map((row) => {
              const state = workflowState(row);
              const waiting = row.running.filter(
                (run) => run.stepType === "approval",
              ).length;
              return (
                <tr key={row.id}>
                  <Cell>
                    <OutLink href={`${iris(row.project.id)}/${row.id}`}>
                      {row.name}
                    </OutLink>
                    {row.description ? (
                      <span className="mt-1 block max-w-md text-xs text-zinc-500">
                        {row.description}
                      </span>
                    ) : null}
                  </Cell>
                  <Cell>
                    <OutLink href={iris(row.project.id)}>
                      {row.project.name}
                    </OutLink>
                  </Cell>
                  <Cell>
                    <ToneChip tone={state.tone}>{state.label}</ToneChip>
                    <span className="mt-1 block text-xs text-zinc-500">
                      {row.draft === null
                        ? ""
                        : `Version ${row.draft} is a draft`}
                      {row.draft !== null && row.startedByAutomations
                        ? " · "
                        : ""}
                      {row.startedByAutomations ? "Started by automations" : ""}
                    </span>
                  </Cell>
                  <Cell muted>
                    {row.published ? stepSummary(row.published.stepTypes) : "—"}
                  </Cell>
                  <Cell>
                    {row.running.length === 0 && row.failedLately === 0 ? (
                      <span className="text-zinc-400">—</span>
                    ) : (
                      <span className="flex flex-col gap-1 text-xs">
                        {row.running.length ? (
                          <span>
                            {row.running.length} going on
                            {waiting
                              ? `, ${waiting} waiting for an approval`
                              : ""}
                          </span>
                        ) : null}
                        {row.failedLately ? (
                          <span className="text-red-600 dark:text-red-400">
                            {row.failedLately} failed this week
                          </span>
                        ) : null}
                      </span>
                    )}
                  </Cell>
                  <Cell>
                    {row.lastRun ? (
                      <>
                        <a
                          href={`${iris(row.project.id)}/${row.id}/runs/${row.lastRun.id}`}
                        >
                          <ToneChip tone={RUN_STATUS[row.lastRun.status].tone}>
                            {RUN_STATUS[row.lastRun.status].label}
                          </ToneChip>
                        </a>
                        <span className="mt-1 block text-xs text-zinc-500">
                          {shortDate(row.lastRun.at)}
                        </span>
                        {row.lastRun.failure ? (
                          <span className="mt-1 block max-w-xs text-xs text-zinc-500">
                            {row.lastRun.failure}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-zinc-400">Never run</span>
                    )}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        </Panel>
      )}
    </div>
  );
}
