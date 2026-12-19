import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  CheckCircleIcon,
  CreateDialog,
  HierarchyIcon,
  IdBadgeIcon,
  KeyIcon,
  OverviewSkeleton,
  PageHeader,
  StatTiles,
} from "@aether-os/harmonia";

import { loadAccess } from "@/lib/access";
import { listDepartments, listTeamMembers, listTeams } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { peopleTotals, personRows } from "@/lib/people";

import { createPersonAction } from "./actions";
import { PeopleTable } from "./people-table";
import { PersonForm } from "./person-form";

type Props = PageProps<"/orgs/[organizationId]/people">;

/**
 * The organization's people: totals, then a table (title, departments,
 * teams, access) to search, filter and open; and someone new.
 */
export default function People({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading people" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/people");
  const session = await requireAdmin(organizationId, path);
  const token = session.accessToken;
  const [access, departments, teams] = await Promise.all([
    loadAccess(session, organizationId),
    listDepartments(token, organizationId),
    listTeams(token, organizationId),
  ]);
  // Each active team's members (a call per team: an organization has tens of teams).
  const activeTeams = await Promise.all(
    teams
      .filter((team) => team.status === "active")
      .map(async (team) => ({
        id: team.id,
        name: team.name,
        personIds: (await listTeamMembers(token, organizationId, team.id)).map(
          (m) => m.personId,
        ),
      })),
  );

  const rows = personRows(
    access.persons,
    departments,
    activeTeams,
    access.members,
  );
  const totals = peopleTotals(rows);
  const stats: {
    label: string;
    value: number;
    detail?: string;
    Icon: ComponentType<SVGProps<SVGSVGElement>>;
  }[] = [
    { label: "People", value: totals.people, Icon: IdBadgeIcon },
    {
      label: "Signed up",
      value: totals.signedUp,
      detail:
        totals.people > 0
          ? `${Math.round((totals.signedUp / totals.people) * 100)}%`
          : undefined,
      Icon: CheckCircleIcon,
    },
    {
      label: "With access",
      value: totals.withAccess,
      detail:
        [
          totals.awaitingAccess > 0 ? `${totals.awaitingAccess} waiting` : null,
          totals.invited > 0 ? `${totals.invited} invited` : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      Icon: KeyIcon,
    },
    {
      label: "Without a department",
      value: totals.withoutDepartment,
      Icon: HierarchyIcon,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "People" },
        ]}
        title="People"
        count={totals.people}
        description={
          <>
            Everyone in the organization and its departments. Each is linked to
            their Aether-os account by email address once they sign up.
          </>
        }
      >
        <CreateDialog
          label="Add person"
          title="Add someone"
          description="They're linked to the Aether-os user with the same email address once they sign up. Invite them now, or give them access once they've signed up."
        >
          <PersonForm
            action={createPersonAction.bind(null, organizationId)}
            departments={departments}
            submitLabel="Add person"
          />
        </CreateDialog>
      </PageHeader>

      <StatTiles stats={stats} />

      <PeopleTable
        rows={rows}
        departments={departments
          .filter((d) => d.status === "active")
          .map((d) => ({ id: d.id, name: d.name }))}
        base={path}
      />
    </div>
  );
}
