import { Suspense } from "react";

import { AlertIcon, PulseIcon, SlidersIcon, ZapIcon } from "@aether-os/design";

import { listAgents } from "@/lib/api/agora";
import {
  listAutomations,
  listRecentAutomationRuns,
  listWorkflows,
  type AutomationRun,
} from "@/lib/api/kairos";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { orgPath, orNull } from "@/lib/pages";
import {
  AUTOMATION_STATUS,
  RUN_STATUS,
  triggerAttention,
  triggerGroups,
  triggerRows,
  triggerTotals,
} from "@/lib/triggers";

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

type Props = PageProps<"/orgs/[organizationId]/triggers">;

/**
 * Every active project's automations (Kairos), grouped by what fires them:
 * what each starts, as which service account, when a schedule fires next,
 * its last run and the week's refusals. Read only: written, paused and
 * archived in Iris.
 */
export default function TriggersPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the triggers" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/triggers"),
  );
  const [projects, agents, accounts] = await Promise.all([
    listProjects(token, organizationId),
    orNull(listAgents(token, organizationId)),
    orNull(listServiceAccounts(token, organizationId)),
  ]);
  const active = projects.filter((project) => project.status === "active");
  // Kairos is this page's source: if it doesn't answer, the error page says so.
  const [automations, workflows] = await Promise.all([
    Promise.all(
      active.map((p) => listAutomations(token, organizationId, p.id)),
    ).then((l) => l.flat()),
    Promise.all(
      active.map((p) => listWorkflows(token, organizationId, p.id)),
    ).then((l) => l.flat()),
  ]);
  const runs = await Promise.all(
    automations
      .filter((automation) => automation.status !== "archived")
      .map(
        async (automation) =>
          [
            automation.id,
            await listRecentAutomationRuns(
              token,
              organizationId,
              automation.projectId,
              automation.id,
            ),
          ] as [string, AutomationRun[]],
      ),
  );
  const rows = triggerRows(
    automations,
    new Map(runs),
    {
      projects: new Map(projects.map((p) => [p.id, p.name])),
      agents: new Map((agents ?? []).map((a) => [a.id, a.name])),
      workflows: new Map(
        workflows.map((w) => [
          w.id,
          { name: w.name, published: w.publishedVersionId !== null },
        ]),
      ),
      serviceAccounts: new Map((accounts ?? []).map((a) => [a.id, a.name])),
    },
    new Date(),
  );
  const totals = triggerTotals(rows);
  const project = (projectId: string) =>
    `${config.irisUrl}/orgs/${organizationId}/projects/${projectId}`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Automation"
        title="Triggers"
        count={totals.active}
        description="Kairos's automations in every active project: what fires each one (a schedule, a GitHub issue, work assigned to an agent, a task's outcome or another platform event) and what it starts, a task or a workflow, as its own service account. They're written, paused and archived in Iris."
      />

      <StatTiles
        stats={[
          { label: "Active", value: String(totals.active), Icon: ZapIcon },
          { label: "Paused", value: String(totals.paused), Icon: SlidersIcon },
          {
            label: "Started this week",
            value: String(totals.startedThisWeek),
            title:
              "Tasks and workflow runs started in the last 7 days (of each automation's newest 20 runs)",
            Icon: PulseIcon,
          },
          {
            label: "Refused this week",
            value: String(totals.refusedThisWeek),
            title: "Runs Hephaestus or Kairos refused in the last 7 days",
            Icon: AlertIcon,
          },
        ]}
      />

      <Attention items={triggerAttention(rows)} />
      {agents === null || accounts === null ? (
        <Unavailable>
          {agents === null ? "Agora" : "Pistis"} can&apos;t be reached right
          now, so some {agents === null ? "agents" : "service accounts"}{" "}
          aren&apos;t named.
        </Unavailable>
      ) : null}

      {rows.length === 0 ? (
        <Panel title="No automations yet">
          <Empty>
            None of the active projects has an automation. Add one on a
            project&apos;s Automations page in Iris.
          </Empty>
        </Panel>
      ) : (
        triggerGroups(rows).map((group) => (
          <Panel
            key={group.value}
            title={`${group.label} (${group.rows.length})`}
            description={group.description}
          >
            <Table
              headings={[
                "Automation",
                "Fires on",
                "Starts",
                "Runs as",
                "Status",
                "Last run",
              ]}
            >
              {group.rows.map((row) => {
                const status = AUTOMATION_STATUS[row.status];
                return (
                  <tr key={row.id}>
                    <Cell>
                      <OutLink
                        href={`${project(row.project.id)}/automations/${row.id}`}
                      >
                        {row.name}
                      </OutLink>
                      <span className="mt-1 block text-xs text-zinc-500">
                        {row.project.name}
                      </span>
                    </Cell>
                    <Cell>
                      <span className="block max-w-xs">{row.trigger}</span>
                      {row.nextFireAt ? (
                        <span className="mt-1 block text-xs text-zinc-500">
                          Next {shortDate(row.nextFireAt)}
                        </span>
                      ) : null}
                    </Cell>
                    <Cell>
                      {row.action.workflowId ? (
                        <OutLink
                          href={`${project(row.project.id)}/workflows/${row.action.workflowId}`}
                        >
                          {row.action.text}
                        </OutLink>
                      ) : (
                        <span className="block max-w-xs">
                          {row.action.text}
                        </span>
                      )}
                      <span className="mt-1 block text-xs text-zinc-500">
                        {[
                          row.workflowPublished === false
                            ? "nothing published"
                            : null,
                          row.maxActiveTasks
                            ? `at most ${row.maxActiveTasks} at once`
                            : null,
                          row.needsReview ? "results reviewed" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Cell>
                    <Cell muted>
                      {row.runsAs ? (
                        <>
                          {row.runsAs.name}
                          {row.runsAs.own ? null : (
                            <span className="block text-xs text-amber-600 dark:text-amber-400">
                              Not its own
                            </span>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </Cell>
                    <Cell>
                      <ToneChip tone={status.tone}>{status.label}</ToneChip>
                    </Cell>
                    <Cell>
                      {row.lastRun ? (
                        <>
                          <ToneChip tone={RUN_STATUS[row.lastRun.status].tone}>
                            {RUN_STATUS[row.lastRun.status].label}
                          </ToneChip>
                          <span className="mt-1 block text-xs text-zinc-500">
                            {shortDate(row.lastRun.at)}
                            {row.lastRun.taskId ? (
                              <>
                                {" · "}
                                <a
                                  href={`${project(row.project.id)}/tasks/${row.lastRun.taskId}`}
                                  className="hover:underline"
                                >
                                  its task
                                </a>
                              </>
                            ) : null}
                            {row.lastRun.workflowRunId &&
                            row.action.workflowId ? (
                              <>
                                {" · "}
                                <a
                                  href={`${project(row.project.id)}/workflows/${row.action.workflowId}/runs/${row.lastRun.workflowRunId}`}
                                  className="hover:underline"
                                >
                                  its run
                                </a>
                              </>
                            ) : null}
                          </span>
                          {row.lastRun.status === "rejected" &&
                          row.latestRejection ? (
                            <span className="mt-1 block max-w-xs text-xs text-zinc-500">
                              {row.latestRejection.message}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-zinc-400">
                          {row.status === "archived" ? "—" : "Never fired"}
                        </span>
                      )}
                    </Cell>
                  </tr>
                );
              })}
            </Table>
          </Panel>
        ))
      )}
    </div>
  );
}
