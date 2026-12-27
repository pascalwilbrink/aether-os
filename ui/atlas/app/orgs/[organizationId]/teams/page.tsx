import Link from "next/link";
import { Suspense, type ComponentType, type SVGProps } from "react";

import { HierarchyIcon, IdBadgeIcon, UsersIcon } from "@aether-os/design";

import {
  listDepartments,
  listPersons,
  listTeamMembers,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { teamCards, teamPeople } from "@/lib/teams";

import { CreateDialog } from "../../../components/create-dialog";
import { createTeamAction } from "./actions";
import { TeamForm } from "./team-form";
import { TeamsGrid } from "./teams-grid";

type Props = PageProps<"/orgs/[organizationId]/teams">;

/**
 * The organization's teams as cards (departments and members), to search,
 * filter and open; totals; and a new team.
 */
export default function Teams({ params }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/teams");
  const { accessToken } = await requireAdmin(organizationId, path);
  const [teams, departments, persons] = await Promise.all([
    listTeams(accessToken, organizationId),
    listDepartments(accessToken, organizationId),
    listPersons(accessToken, organizationId),
  ]);
  // Each team's members (a call per team: an organization has tens of teams).
  const members = new Map(
    await Promise.all(
      teams.map(
        async (team) =>
          [
            team.id,
            (await listTeamMembers(accessToken, organizationId, team.id)).map(
              (member) => member.personId,
            ),
          ] as const,
      ),
    ),
  );

  const cards = teamCards(teams, members, persons, departments);
  const activeDepartments = departments.filter((d) => d.status === "active");
  const people = teamPeople(cards, persons);
  const activeTeams = cards.filter((card) => card.status === "active");

  const totals: {
    label: string;
    value: number;
    Icon: ComponentType<SVGProps<SVGSVGElement>>;
  }[] = [
    { label: "Teams", value: activeTeams.length, Icon: UsersIcon },
    {
      label: "Departments with teams",
      value: activeDepartments.filter((d) =>
        activeTeams.some((card) => card.departments.some((x) => x.id === d.id)),
      ).length,
      Icon: HierarchyIcon,
    },
    { label: "People in teams", value: people.inTeams, Icon: IdBadgeIcon },
    {
      label: "People without a team",
      value: people.withoutTeam,
      Icon: IdBadgeIcon,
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
          Organization
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">Teams</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Teams
            <span className="text-base font-normal text-zinc-500">
              {activeTeams.length}
            </span>
          </h1>
          <p className="mt-2 text-zinc-500">
            Groups of people working together, across any of the
            organization&apos;s departments.
          </p>
        </div>
        <CreateDialog
          label="Create team"
          title="New team"
          description="People working together, in any of the organization's departments. Someone can be in many teams."
        >
          <TeamForm
            action={createTeamAction.bind(null, organizationId)}
            departments={departments}
            submitLabel="Create team"
          />
        </CreateDialog>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {totals.map(({ label, value, Icon }) => (
          <div
            key={label}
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

      <TeamsGrid
        cards={cards}
        departments={activeDepartments.map((d) => ({ id: d.id, name: d.name }))}
        base={path}
      />
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading teams">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-20 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={`h-64 ${block}`} />
        ))}
      </div>
    </div>
  );
}
