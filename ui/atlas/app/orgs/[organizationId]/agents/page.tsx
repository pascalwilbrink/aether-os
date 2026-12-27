import Link from "next/link";
import { Suspense } from "react";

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
    <Suspense fallback={<Skeleton />}>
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
      tone: "text-zinc-900 dark:text-zinc-50",
    },
    {
      label: "Active",
      value: totals.active,
      tone: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Published",
      value: totals.published,
      tone: "text-violet-600 dark:text-violet-400",
      title: "Active agents with a published version: they can run",
    },
    {
      label: "Needs attention",
      value: totals.needsAttention,
      tone:
        totals.needsAttention > 0
          ? "text-rose-600 dark:text-rose-400"
          : "text-zinc-900 dark:text-zinc-50",
      title: "Active agents without a published version: they can't run",
    },
  ];

  return (
    <div className="space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-zinc-500"
      >
        <Link
          href={orgPath(organizationId)}
          className="hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          AI workforce
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">Directory</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Agents
            <span className="text-base font-normal text-zinc-500">
              {totals.active}
            </span>
          </h1>
          <p className="mt-2 text-zinc-500">
            The organization&apos;s agent definitions (Agora): what each can
            use, and whether a version is published to run.
          </p>
        </div>
        <AgentFactory
          action={createAgentAction.bind(null, organizationId)}
          options={options}
          base={path}
          openOnLoad={openFactory}
        />
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            title={stat.title}
            className="rounded-2xl border border-zinc-200 bg-white px-6 py-5 dark:border-zinc-800 dark:bg-[#141418]"
          >
            <p className="text-sm text-zinc-500">{stat.label}</p>
            <p
              className={`mt-2 text-3xl font-bold tracking-tight ${stat.tone}`}
            >
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      <AgentsDirectory cards={cards} base={path} />
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading agents">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-28 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-72 ${block}`} />
        ))}
      </div>
    </div>
  );
}
