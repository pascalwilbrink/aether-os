import { Suspense } from "react";

import {
  CheckCircleIcon,
  FlaskIcon,
  PulseIcon,
  TargetIcon,
} from "@aether-os/design";

import { listAgents } from "@/lib/api/agora";
import {
  getSuiteVersion,
  listEvaluations,
  listEvaluators,
  listEvaluatorVersions,
  listSuites,
  type EvaluatorVersion,
} from "@/lib/api/kriterion";
import { listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  agentSuiteResults,
  dollars,
  evaluationRows,
  evaluationStatusLabel,
  evaluationTotals,
  evaluatorRows,
  percent,
  suiteRows,
} from "@/lib/evaluations";
import { orgPath, orNull } from "@/lib/pages";

import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
  shortDate,
} from "../../../components/detail";
import {
  Cell,
  IrisLink,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  Unavailable,
  type Tone,
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/evaluations">;

/** How many of the latest evaluations the page lists. */
const SHOWN = 25;

/**
 * Kriterion across the organization: the evaluators that judge `judge`
 * checks (the version new checks pin, its model and threshold), the suites,
 * every project's latest evaluations (pass rate, cost) and each agent's
 * best result per suite. Read only: evaluators and suites are written, and
 * evaluations started, in Iris.
 */
export default function EvaluationsPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the evaluations" />}>
      <Content params={params} />
    </Suspense>
  );
}

const STATUS_TONE: Record<"running" | "completed" | "cancelled", Tone> = {
  running: "info",
  completed: "good",
  cancelled: "muted",
};

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/evaluations"),
  );
  // Kriterion is this page's source: if it doesn't answer, the error page says so.
  const [evaluators, suites, projects, agents] = await Promise.all([
    listEvaluators(token, organizationId),
    listSuites(token, organizationId),
    listProjects(token, organizationId),
    orNull(listAgents(token, organizationId)),
  ]);
  const active = projects.filter((project) => project.status === "active");
  const [evaluatorVersions, suiteCases, evaluations] = await Promise.all([
    Promise.all(
      evaluators.map(
        async (evaluator) =>
          [
            evaluator.id,
            await listEvaluatorVersions(token, organizationId, evaluator.id),
          ] as [string, EvaluatorVersion[]],
      ),
    ),
    Promise.all(
      suites
        .filter((suite) => suite.latestVersion > 0)
        .map(async (suite) => {
          const version = await orNull(
            getSuiteVersion(
              token,
              organizationId,
              suite.id,
              suite.latestVersion,
            ),
          );
          return version
            ? [[suite.id, version.cases.length] as [string, number]]
            : [];
        }),
    ).then((lists) => lists.flat()),
    Promise.all(
      active.map((project) =>
        listEvaluations(token, organizationId, project.id),
      ),
    ).then((lists) => lists.flat()),
  ]);

  const rows = evaluationRows(evaluations, {
    projects: new Map(projects.map((p) => [p.id, p.name])),
    suites: new Map(suites.map((s) => [s.id, s.name])),
    agents: new Map((agents ?? []).map((a) => [a.id, a.name])),
  });
  const totals = evaluationTotals(rows, new Date());
  const judges = evaluatorRows(evaluators, new Map(evaluatorVersions));
  const suiteList = suiteRows(suites, new Map(suiteCases), evaluations);
  const best = agentSuiteResults(rows);
  const iris = `${config.irisUrl}/orgs/${organizationId}`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="AI workforce"
        title="Evaluations"
        description="How well the organization's agents do the work: evaluators judge tasks' results against a rubric, suites hold the cases an agent version is run on, and each evaluation runs one agent version through a suite in a project. Written and started in Iris."
      />

      <StatTiles
        stats={[
          {
            label: "Running now",
            value: String(totals.running),
            Icon: PulseIcon,
          },
          {
            label: "Completed (30 days)",
            value: String(totals.completed30d),
            Icon: CheckCircleIcon,
          },
          {
            label: "Mean pass rate (30 days)",
            value: percent(totals.meanPassRate),
            title: "Over the evaluations completed in the last 30 days",
            Icon: TargetIcon,
          },
          {
            label: "Cost (30 days)",
            value: dollars(totals.cost30d),
            title:
              "What the evaluations' tasks' model calls cost, as Kriterion last checked",
            Icon: FlaskIcon,
          },
        ]}
      />

      <Panel
        title={`Latest evaluations (${Math.min(rows.length, SHOWN)} of ${rows.length})`}
        description="Every project's, newest first. Each opens in Iris with its results and their tasks."
      >
        {rows.length === 0 ? (
          <Empty>
            No evaluations yet. Start one from a project&apos;s Evaluations tab
            in Iris.
          </Empty>
        ) : (
          <Table
            headings={[
              "Started",
              "Project",
              "Agent",
              "Suite",
              "Status",
              "Pass rate",
              "Cost",
            ]}
          >
            {rows.slice(0, SHOWN).map((row) => (
              <tr key={row.id}>
                <Cell>
                  <OutLink
                    href={`${iris}/projects/${row.project.id}/evaluations/${row.id}`}
                  >
                    {shortDate(row.createdAt)}
                  </OutLink>
                </Cell>
                <Cell muted>{row.project.name}</Cell>
                <Cell>{row.agent.name}</Cell>
                <Cell muted>
                  {row.suite} · v{row.suiteVersion}
                </Cell>
                <Cell>
                  <ToneChip tone={STATUS_TONE[row.status]}>
                    {evaluationStatusLabel[row.status]}
                  </ToneChip>
                  {row.stoppedByCost ? (
                    <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">
                      Stopped at its cost limit
                    </span>
                  ) : null}
                </Cell>
                <Cell>
                  {percent(row.passRate)}
                  <span className="block text-xs text-zinc-500">
                    {row.results} {row.results === 1 ? "result" : "results"}
                  </span>
                </Cell>
                <Cell muted>{dollars(row.costUsd)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {agents === null ? (
        <Unavailable>
          Agora can&apos;t be reached right now, so agents aren&apos;t named.
        </Unavailable>
      ) : null}

      {best.length > 0 ? (
        <Panel
          title="Best results"
          description="Each agent's best pass rate per suite, from its completed evaluations."
        >
          <Table headings={["Agent", "Suite", "Best pass rate", "Evaluations"]}>
            {best.map((result) => (
              <tr key={`${result.agent}:${result.suite}`}>
                <Cell>{result.agent}</Cell>
                <Cell muted>{result.suite}</Cell>
                <Cell>{percent(result.passRate)}</Cell>
                <Cell muted>{result.runs}</Cell>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          title={`Evaluators (${judges.length})`}
          description="LLM judges for the judge checks on tasks. A new check pins the published version."
          aside={
            <IrisLink href={`${iris}/evaluators`}>Manage in Iris</IrisLink>
          }
        >
          {judges.length === 0 ? (
            <Empty>No evaluators yet.</Empty>
          ) : (
            <Table headings={["Evaluator", "Judges with", "Passes at"]}>
              {judges.map((judge) => (
                <tr key={judge.id}>
                  <Cell>
                    <OutLink href={`${iris}/evaluators/${judge.id}`}>
                      {judge.name}
                    </OutLink>
                    <span className="mt-1 block text-xs text-zinc-500">
                      {judge.status === "archived"
                        ? "Archived"
                        : judge.published
                          ? `Version ${judge.published.version}`
                          : "Nothing published"}
                      {judge.draft ? ` · draft ${judge.draft}` : ""}
                    </span>
                  </Cell>
                  <Cell muted>{judge.published?.model ?? "—"}</Cell>
                  <Cell muted>
                    {judge.published
                      ? percent(judge.published.passThreshold)
                      : "—"}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </Panel>

        <Panel
          title={`Suites (${suiteList.length})`}
          description="Cases with acceptance criteria that an agent version is run on."
          aside={<IrisLink href={`${iris}/suites`}>Manage in Iris</IrisLink>}
        >
          {suiteList.length === 0 ? (
            <Empty>No suites yet.</Empty>
          ) : (
            <Table
              headings={["Suite", "Latest", "Cases", "Recent evaluations"]}
            >
              {suiteList.map((suite) => (
                <tr key={suite.id}>
                  <Cell>
                    <OutLink href={`${iris}/suites/${suite.id}`}>
                      {suite.name}
                    </OutLink>
                    {suite.status === "archived" ? (
                      <span className="mt-1 block text-xs text-zinc-500">
                        Archived
                      </span>
                    ) : null}
                  </Cell>
                  <Cell muted>
                    {suite.latestVersion
                      ? `Version ${suite.latestVersion}`
                      : "—"}
                  </Cell>
                  <Cell muted>{suite.cases ?? "—"}</Cell>
                  <Cell muted>{suite.evaluations}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </div>
    </div>
  );
}
