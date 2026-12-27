import Link from "next/link";
import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  AgentIcon,
  CheckCircleIcon,
  CouncilIcon,
  ShieldCheckIcon,
} from "@aether-os/design";

import { listAgents, listCouncils, listCouncilVersions } from "@/lib/api/agora";
import { requireAdmin } from "@/lib/auth/current";
import { councilCards, councilTotals } from "@/lib/councils";
import { orgPath } from "@/lib/pages";

import { CreateDialog } from "../../../components/create-dialog";
import { createCouncilAction } from "./actions";
import { NewCouncilForm } from "./council-forms";
import { CouncilsGrid } from "./councils-grid";

type Props = PageProps<"/orgs/[organizationId]/councils">;

/**
 * The organization's councils (Agora): totals, then each council with its
 * facilitator and member agents, to search and filter. New council creates
 * one (Agora) and opens its Versions tab; each card opens its page, where
 * versions are written, published and the council archived.
 */
export default function Councils({ params }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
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
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-zinc-500"
      >
        <Link
          href={orgPath(organizationId, "/agents")}
          className="hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          AI workforce
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">Councils</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Councils
            <span className="text-base font-normal text-zinc-500">
              {totals.active}
            </span>
          </h1>
          <p className="mt-2 text-zinc-500">
            Teams of agents (Agora): a facilitator and members who deliberate,
            plan and delegate together. Sessions with them start in Iris.
          </p>
        </div>
        <CreateDialog
          label="New council"
          title="New council"
          description="Name it and say what it's for; its facilitator and members come in its first version."
        >
          <NewCouncilForm
            action={createCouncilAction.bind(null, organizationId)}
          />
        </CreateDialog>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, title, Icon }) => (
          <div
            key={label}
            title={title}
            className="flex items-center gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-[#141418]"
          >
            <span className="flex size-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800/80 dark:text-zinc-400">
              <Icon />
            </span>
            <div>
              <p className="text-sm text-zinc-500">{label}</p>
              <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
                {value}
              </p>
            </div>
          </div>
        ))}
      </div>

      <CouncilsGrid cards={cards} base={path} />
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading councils">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-20 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-72 ${block}`} />
        ))}
      </div>
    </div>
  );
}
