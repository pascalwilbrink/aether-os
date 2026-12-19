import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  AgentIcon,
  CheckCircleIcon,
  CouncilIcon,
  largeButtonClass,
  OverviewSkeleton,
  PageHeader,
  PlusIcon,
  ShieldCheckIcon,
  StatTiles,
} from "@aether-os/harmonia";

import { listAgents, listCouncils, listCouncilVersions } from "@/lib/api/agora";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { councilCards, councilTotals } from "@/lib/councils";
import { orgPath } from "@/lib/pages";

import { CouncilsGrid } from "./councils-grid";

type Props = PageProps<"/orgs/[organizationId]/councils">;

/**
 * The organization's councils (Agora): totals, then each council with its
 * facilitator and member agents, to search and filter. Councils are
 * written, published and archived in Iris (Create council goes there); each card opens its page.
 */
export default function Councils({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading councils" cards />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/councils");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  // Agora is this page's source: if it doesn't answer, the error page says so.
  const [councils, agents] = await Promise.all([
    listCouncils(token, organizationId),
    listAgents(token, organizationId),
  ]);
  const versions = new Map(
    await Promise.all(
      councils.map(
        async (council) =>
          [
            council.id,
            await listCouncilVersions(token, organizationId, council.id),
          ] as const,
      ),
    ),
  );
  const cards = councilCards(councils, versions, agents);
  const totals = councilTotals(cards);
  const irisCouncils = `${config.irisUrl}/orgs/${organizationId}/councils`;

  const stats: {
    label: string;
    value: number;
    title?: string;
    Icon: ComponentType<SVGProps<SVGSVGElement>>;
  }[] = [
    { label: "Total councils", value: totals.total, Icon: CouncilIcon },
    { label: "Active councils", value: totals.active, Icon: CheckCircleIcon },
    {
      label: "Published",
      value: totals.published,
      title: "Active councils with a published version: sessions can start",
      Icon: ShieldCheckIcon,
    },
    {
      label: "Agents in councils",
      value: totals.agents,
      title: "Different agents in active councils, facilitators included",
      Icon: AgentIcon,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "AI workforce", href: orgPath(organizationId, "/agents") },
          { label: "Councils" },
        ]}
        title="Councils"
        count={totals.active}
        description={
          <>
            Teams of agents (Agora): a facilitator and members who deliberate,
            plan and delegate together. They&apos;re written and published in
            Iris.
          </>
        }
      >
        <a href={`${irisCouncils}/new`} className={largeButtonClass}>
          <PlusIcon width={18} height={18} />
          Create council
        </a>
      </PageHeader>

      <StatTiles stats={stats} />

      <CouncilsGrid cards={cards} base={path} />
    </div>
  );
}
