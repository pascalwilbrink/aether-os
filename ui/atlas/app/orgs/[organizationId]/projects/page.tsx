import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  CheckCircleIcon,
  FolderIcon,
  TargetIcon,
  UsersIcon,
} from "@aether-os/design";

import { loadAccess } from "@/lib/access";
import { listProjectWorkItems } from "@/lib/api/ergon";
import {
  listDepartments,
  listProjectMemberships,
  listProjects,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import {
  healthOf,
  progressOf,
  projectTotals,
  type ProjectCard,
} from "@/lib/projects";

import { CreateDialog } from "../../../components/create-dialog";
import { createProjectAction } from "./actions";
import { NewProjectForm } from "./new-project-form";
import { ProjectsGrid } from "./projects-grid";

type Props = PageProps<"/orgs/[organizationId]/projects">;

/**
 * The organization's projects as cards: their progress and health from
 * their work in Ergon, and who has a role in each (Polis); to search,
 * filter and open (to manage roles, its department, or archive it); and a
 * new one. What happens in a project (tasks, work, its budget) is Iris's.
 */
export default function Projects({ params }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/projects");
  const session = await requireAdmin(organizationId, path);
  const token = session.accessToken;
  const [projects, departments, access] = await Promise.all([
    listProjects(token, organizationId),
    listDepartments(token, organizationId),
    loadAccess(session, organizationId),
  ]);
  // Per project: who has a role (Polis) and its work (Ergon, optional).
  const perProject = await Promise.all(
    projects.map(async (project) => {
      const [roles, work] = await Promise.all([
        listProjectMemberships(token, organizationId, project.id),
        project.status === "archived"
          ? Promise.resolve(null)
          : listProjectWorkItems(token, organizationId, project.id).catch(
              (error: unknown) => {
                unstable_rethrow(error);
                return null;
              },
            ),
      ]);
      return { project, roles, work };
    }),
  );

  const memberName = new Map(access.members.map((m) => [m.userId, m.name]));
  const departmentById = new Map(departments.map((d) => [d.id, d]));
  const now = new Date();

  const cards: ProjectCard[] = perProject
    .map(({ project, roles, work }) => {
      const progress = work === null ? null : progressOf(work, now);
      const department = project.departmentId
        ? departmentById.get(project.departmentId)
        : undefined;
      return {
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        department: department
          ? { id: department.id, name: department.name }
          : null,
        health: healthOf(project.status, progress),
        progress,
        people: roles
          .filter((role) => role.subjectType === "user")
          .map((role) => ({
            id: role.subject,
            name: memberName.get(role.subject) ?? "Unknown user",
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        serviceAccounts: roles.filter((role) => role.subjectType !== "user")
          .length,
      };
    })
    .sort(
      (a, b) =>
        Number(a.health === "archived") - Number(b.health === "archived") ||
        a.name.localeCompare(b.name),
    );

  const activeDepartments = departments
    .filter((d) => d.status === "active")
    .map((d) => ({ id: d.id, name: d.name }));
  const totals = projectTotals(cards);
  const unavailable = totals.ergonAnswered
    ? undefined
    : "Ergon can't be reached";
  const stats: {
    label: string;
    value: string;
    detail?: string;
    Icon: ComponentType<SVGProps<SVGSVGElement>>;
  }[] = [
    {
      label: "Total projects",
      value: String(totals.projects),
      Icon: FolderIcon,
    },
    {
      label: "In progress",
      value: String(totals.inProgress),
      detail: totals.atRisk > 0 ? `${totals.atRisk} at risk` : undefined,
      Icon: TargetIcon,
    },
    {
      label: "Teams involved",
      value: String(totals.teams),
      detail: unavailable,
      Icon: UsersIcon,
    },
    {
      label: "Average progress",
      value: totals.averagePercent === null ? "—" : `${totals.averagePercent}%`,
      detail: unavailable,
      Icon: CheckCircleIcon,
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
        <span className="text-zinc-900 dark:text-zinc-100">Projects</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Projects
            <span className="text-base font-normal text-zinc-500">
              {totals.projects}
            </span>
          </h1>
          <p className="mt-2 text-zinc-500">
            A shared portfolio of work across teams, people and agents. Open one
            to manage who works in it, move it to another department or archive
            it.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={orgPath(organizationId, "/catalog")}
            className="text-sm text-violet-600 hover:text-violet-500 dark:text-violet-400"
          >
            New project from a kit
          </Link>
          <CreateDialog
            label="New project"
            title="New project"
            description="Where agents and people work: its tasks, work, repositories and budget are in Iris."
          >
            <NewProjectForm
              action={createProjectAction.bind(null, organizationId)}
              departments={activeDepartments}
            />
          </CreateDialog>
        </div>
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
                  <span className="truncate text-xs text-zinc-500">
                    {detail}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        ))}
      </div>

      <ProjectsGrid cards={cards} departments={activeDepartments} base={path} />
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading projects">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-20 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-80 ${block}`} />
        ))}
      </div>
    </div>
  );
}
