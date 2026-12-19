import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { listAgents } from "@/lib/api/agora";
import {
  listDepartments,
  listPersons,
  listProjects,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { departmentRows } from "@/lib/departments";
import { orgPath } from "@/lib/pages";

import {
  CreateDialog,
  OverviewSkeleton,
  PageHeader,
  StatTiles,
} from "@aether-os/harmonia";
import { createDepartmentAction } from "./actions";
import { DepartmentForm } from "./department-form";
import { DepartmentsTable } from "./departments-table";

type Props = PageProps<"/orgs/[organizationId]/departments">;

/**
 * The organization's departments: totals, then each department with its
 * teams, people and projects, to search, filter and open; and a new one.
 */
export default function Departments({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading departments" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/departments");
  const { accessToken } = await requireAdmin(organizationId, path);
  const [departments, teams, persons, projects, agents] = await Promise.all([
    listDepartments(accessToken, organizationId),
    listTeams(accessToken, organizationId),
    listPersons(accessToken, organizationId),
    listProjects(accessToken, organizationId),
    // Agora only adds a count: the page works without it.
    listAgents(accessToken, organizationId).catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    }),
  ]);

  const totals = [
    {
      label: "Departments",
      value: departments.filter((d) => d.status === "active").length,
    },
    {
      label: "Teams",
      value: teams.filter((t) => t.status === "active").length,
    },
    { label: "People", value: persons.length },
    {
      label: "AI agents",
      value: agents ? agents.filter((a) => a.status === "active").length : "—",
      title: agents ? undefined : "Agora can't be reached",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "Departments" },
        ]}
        title="Departments"

        description={
          <>
            Explore departments and how people, teams and projects are
            organized.
          </>
        }
      >
        <CreateDialog
          label="New department"
          title="New department"
          description="Departments group projects, people and teams. A project is in at most one; people and teams in any."
        >
          <DepartmentForm
            action={createDepartmentAction.bind(null, organizationId)}
            submitLabel="Create department"
          />
        </CreateDialog>
      </PageHeader>

      <StatTiles stats={totals} />

      <DepartmentsTable
        rows={departmentRows(departments, teams, persons, projects)}
        base={path}
      />
    </div>
  );
}
