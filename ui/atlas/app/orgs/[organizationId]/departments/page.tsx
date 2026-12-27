import Link from "next/link";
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

import { CreateDialog } from "../../../components/create-dialog";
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
    <Suspense fallback={<Skeleton />}>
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
      value: agents ? agents.filter((a) => a.status === "active").length : null,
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
        <span className="text-zinc-900 dark:text-zinc-100">Departments</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Departments
          </h1>
          <p className="mt-2 text-zinc-500">
            Explore departments and how people, teams and projects are
            organized.
          </p>
        </div>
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
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {totals.map((total) => (
          <div
            key={total.label}
            className="rounded-2xl border border-zinc-200 bg-white px-6 py-5 dark:border-zinc-800 dark:bg-[#141418]"
          >
            <p className="text-sm text-zinc-500">{total.label}</p>
            <p
              className="mt-2 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
              title={
                total.value === null ? "Agora can't be reached" : undefined
              }
            >
              {total.value ?? "—"}
            </p>
          </div>
        ))}
      </div>

      <DepartmentsTable
        rows={departmentRows(departments, teams, persons, projects)}
        base={path}
      />
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading departments"
    >
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-28 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className={`h-96 ${block}`} />
    </div>
  );
}
