import { Suspense } from "react";

import { OverviewSkeleton, PageHeader, StatTiles } from "@aether-os/harmonia";

import { agentCards, agentTotals } from "@/lib/agents";
import { listAgents, listAgentVersions } from "@/lib/api/agora";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

import { createAgentAction } from "./actions";
import { AgentFactory } from "./agent-factory";
import { AgentsDirectory } from "./agents-directory";
import { factoryOptions } from "./factory-options";

type Props = PageProps<"/orgs/[organizationId]/agents">;

/**
 * The organization's agents (Agora): totals, then each agent with its
 * published version, to search and filter. Agents are written, published
 * and archived in Iris; "Create agent" makes one here (the wizard), and
 * each card opens its page.
 */
export default function Agents({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading agents" cards />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId } = await params;
  const openFactory = (await searchParams).create === "1";
  const path = orgPath(organizationId, "/agents");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  // Agora is this page's source: if it doesn't answer, the error page says so.
  const [agents, options] = await Promise.all([
    listAgents(token, organizationId),
    factoryOptions(token, organizationId),
  ]);
  const versions = new Map(
    await Promise.all(
      agents.map(
        async (agent) =>
          [
            agent.id,
            await listAgentVersions(token, organizationId, agent.id),
          ] as const,
      ),
    ),
  );
  const cards = agentCards(agents, versions);
  const totals = agentTotals(cards);

  const stats = [
    {
      label: "Total definitions",
      value: totals.total,
      valueClass: "text-zinc-900 dark:text-zinc-50",
    },
    {
      label: "Active",
      value: totals.active,
      valueClass: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Published",
      value: totals.published,
      valueClass: "text-violet-600 dark:text-violet-400",
      title: "Active agents with a published version: they can run",
    },
    {
      label: "Needs attention",
      value: totals.needsAttention,
      valueClass:
        totals.needsAttention > 0
          ? "text-rose-600 dark:text-rose-400"
          : "text-zinc-900 dark:text-zinc-50",
      title: "Active agents without a published version: they can't run",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "AI workforce", href: orgPath(organizationId) },
          { label: "Directory" },
        ]}
        title="Agents"
        count={totals.active}
        description={
          <>
            The organization&apos;s agent definitions (Agora): what each can
            use, and whether a version is published to run.
          </>
        }
      >
        <AgentFactory
          action={createAgentAction.bind(null, organizationId)}
          options={options}
          base={path}
          openOnLoad={openFactory}
        />
      </PageHeader>

      <StatTiles stats={stats} />

      <AgentsDirectory cards={cards} base={path} />
    </div>
  );
}
