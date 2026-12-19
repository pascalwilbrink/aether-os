import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  CreateDialog,
  HierarchyIcon,
  IdBadgeIcon,
  OverviewSkeleton,
  PageHeader,
  StatTiles,
  UsersIcon,
} from "@aether-os/harmonia";

import {
  listDepartments,
  listPersons,
  listTeamMembers,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { teamCards, teamPeople } from "@/lib/teams";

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
    <Suspense fallback={<OverviewSkeleton label="Loading teams" cards />}>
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
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "Teams" },
        ]}
        title="Teams"
        count={activeTeams.length}
        description={
          <>
            Groups of people working together, across any of the
            organization&apos;s departments.
          </>
        }
      >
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
      </PageHeader>

      <StatTiles stats={totals} />

      <TeamsGrid
        cards={cards}
        departments={activeDepartments.map((d) => ({ id: d.id, name: d.name }))}
        base={path}
      />
    </div>
  );
}
