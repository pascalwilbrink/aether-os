import Link from "next/link";
import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  CheckCircleIcon,
  HierarchyIcon,
  IdBadgeIcon,
  KeyIcon,
} from "@aether-os/design";

import { loadAccess } from "@/lib/access";
import { listDepartments, listTeamMembers, listTeams } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { peopleTotals, personRows } from "@/lib/people";

import { CreateDialog } from "../../../components/create-dialog";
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
    <Suspense fallback={<Skeleton />}>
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
        <span className="text-zinc-900 dark:text-zinc-100">People</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            People
            <span className="text-base font-normal text-zinc-500">
              {totals.people}
            </span>
          </h1>
          <p className="mt-2 text-zinc-500">
            Everyone in the organization and its departments. Each is linked to
            their Aether-os account by email address once they sign up.
          </p>
        </div>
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
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, detail, Icon }) => (
          <div
            key={label}
            className="flex items-center gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-[#141418]"
          >
            <span className="flex size-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800/80 dark:text-zinc-400">
              <Icon />
            </span>
            <div className="min-w-0">
              <p className="text-sm text-zinc-500">{label}</p>
              <p className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
                  {value}
                </span>
                {detail ? (
                  <span className="text-xs text-zinc-500">{detail}</span>
                ) : null}
              </p>
            </div>
          </div>
        ))}
      </div>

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

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading people">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-20 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className={`h-[28rem] ${block}`} />
    </div>
  );
}
