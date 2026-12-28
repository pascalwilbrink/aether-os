import { Sparkline } from "@aether-os/design";
import { Suspense } from "react";

import {
  lastWeeks,
  points,
  qualityRow,
  regressionLabel,
  sortQuality,
  successTrend,
  verdictLabel,
  type QualityRow,
} from "@/lib/agent-quality";
import { listAgents, listAgentVersions } from "@/lib/api/agora";
import { ApiError } from "@/lib/api/http";
import { compareAgentVersions, weeklyOutcomes } from "@/lib/api/kriterion";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { percent } from "@/lib/evaluations";
import { orgPath, orNull } from "@/lib/pages";

import { DetailSkeleton, Empty, Panel } from "../../../components/detail";
import {
  Cell,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  type Tone,
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/agent-quality">;

/**
 * Whether the organization's agents are getting better: every active
 * agent's latest version against the one before (success rate, from
 * Kriterion's outcomes of real work, not evaluations) and its success rate
 * week by week; worse versions first, then what changed most. Each opens
 * the agent's Outcomes page in Iris.
 */
export default function AgentQualityPage({ params }: Props) {
  return (
    <Suspense
      fallback={<DetailSkeleton label="Loading the agents' outcomes" />}
    >
      <Content params={params} />
    </Suspense>
  );
}

const VERDICT_TONE: Record<NonNullable<QualityRow["verdict"]>, Tone> = {
  better: "good",
  worse: "bad",
  no_clear_difference: "muted",
  too_few: "muted",
};

/** The highest version number Agora published (deprecated ones count). */
function latestPublished(
  versions: readonly { version: number; status: string }[],
): number | null {
  const numbers = versions
    .filter((version) => version.status !== "draft")
    .map((version) => version.version);
  return numbers.length > 0 ? Math.max(...numbers) : null;
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/agent-quality"),
  );
  const agents = (await listAgents(token, organizationId)).filter(
    (agent) => agent.status === "active",
  );
  const weeks = lastWeeks(new Date());
  const from = `${weeks[0]}T00:00:00Z`;
  // Kriterion is this page's source: if it doesn't answer, the error page says so.
  const rows = await Promise.all(
    agents.map(async (agent) => {
      const [comparison, weekly, versions] = await Promise.all([
        compareAgentVersions(token, organizationId, agent.id).catch(
          (error: unknown) => {
            if (error instanceof ApiError && error.status === 404) return null;
            throw error;
          },
        ),
        weeklyOutcomes(token, organizationId, agent.id, from),
        orNull(listAgentVersions(token, organizationId, agent.id)),
      ]);
      return qualityRow(
        agent,
        comparison,
        new Map(
          (versions ?? []).map((version) => [version.id, version.version]),
        ),
        successTrend(weeks, weekly.groups),
        latestPublished(versions ?? []),
      );
    }),
  );
  const sorted = sortQuality(rows);
  const iris = `${config.irisUrl}/orgs/${organizationId}`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="AI workforce"
        title="Agent quality"
        description="Whether the organization's agents are getting better, from how their real tasks went (not evaluations): each agent's latest version against the one before, and its success rate over the last 12 weeks. A version is only called better or worse when both have 20 finished tasks and the difference is beyond chance. Each agent opens in Iris with the full picture."
      />
      <Panel
        title={`Agents (${sorted.length})`}
        description="Regressions first (a latest version Kriterion found clearly worse than the one before, and told the owners and admins about, until a newer version is published), then worse versions, then what changed most. Infrastructure failures aren't held against an agent."
      >
        {sorted.length === 0 ? (
          <Empty>No active agents yet.</Empty>
        ) : (
          <Table
            headings={[
              "Agent",
              "Latest version",
              "Success rate",
              "Change",
              "Last 12 weeks",
            ]}
          >
            {sorted.map((row) => (
              <tr key={row.agentId}>
                <Cell>
                  <OutLink href={`${iris}/agents/${row.agentId}/outcomes`}>
                    {row.name}
                  </OutLink>
                </Cell>
                <Cell muted>
                  {row.outcomes === 0
                    ? "No finished tasks"
                    : `${row.version === null ? "Latest" : `v${row.version}`}${
                        row.against === null ? "" : ` against v${row.against}`
                      }`}
                </Cell>
                <Cell>
                  {row.successRate ? percent(row.successRate.value) : "—"}
                  {row.successRate ? (
                    <span className="block text-xs text-zinc-500">
                      n = {row.successRate.count}
                      {row.againstSuccessRate
                        ? ` (before: ${percent(row.againstSuccessRate.value)}, n = ${row.againstSuccessRate.count})`
                        : ""}
                    </span>
                  ) : null}
                </Cell>
                <Cell>
                  {row.regressions.map((measure) => (
                    <span key={measure} className="mb-1 block">
                      <ToneChip tone="bad">{regressionLabel[measure]}</ToneChip>
                    </span>
                  ))}
                  {row.verdict ? (
                    <>
                      <ToneChip tone={VERDICT_TONE[row.verdict]}>
                        {verdictLabel[row.verdict]}
                      </ToneChip>
                      <span className="mt-1 block text-xs text-zinc-500">
                        {points(row.change)}
                      </span>
                    </>
                  ) : (
                    <span className="text-zinc-500">
                      {row.outcomes > 0 ? "Only one version so far" : "—"}
                    </span>
                  )}
                </Cell>
                <Cell>
                  <Sparkline
                    label={`${row.name}'s success rate per week: ${row.trend
                      .map((value) => percent(value))
                      .join(", ")}`}
                    values={row.trend}
                  />
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
