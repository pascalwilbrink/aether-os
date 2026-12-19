import { unstable_rethrow } from "next/navigation";
import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  ArrowUpRightIcon,
  CheckCircleIcon,
  FolderIcon,
  largeButtonClass,
  OverviewSkeleton,
  PageHeader,
  StatTiles,
  TargetIcon,
  UsersIcon,
} from "@aether-os/harmonia";

import { loadAccess } from "@/lib/access";
import { listProjectWorkItems } from "@/lib/api/ergon";
import {
  listDepartments,
  listProjectMemberships,
  listProjects,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { orgPath } from "@/lib/pages";
import {
  healthOf,
  progressOf,
  projectTotals,
  type ProjectCard,
} from "@/lib/projects";

import { ProjectsGrid } from "./projects-grid";

type Props = PageProps<"/orgs/[organizationId]/projects">;

/**
 * The organization's projects as cards: their progress and health from
 * their work in Ergon, and who has a role in each (Polis); to search,
 * filter and open (to manage roles). Projects are created in Iris.
 */
export default function Projects({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading projects" cards />}>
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
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "Projects" },
        ]}
        title="Projects"
        count={totals.projects}
        description={
          <>
            A shared portfolio of work across teams, people and agents. Open one
            to manage who works in it.
          </>
        }
      >
        {/* Projects are created and changed in Iris. */}
        <a
          href={`${config.irisUrl}/orgs/${organizationId}/projects`}
          title="Projects are created in Iris"
          className={largeButtonClass}
        >
          New project
          <ArrowUpRightIcon width={16} height={16} />
        </a>
      </PageHeader>

      <StatTiles stats={stats} />

      <ProjectsGrid
        cards={cards}
        departments={departments
          .filter((d) => d.status === "active")
          .map((d) => ({ id: d.id, name: d.name }))}
        base={path}
      />
    </div>
  );
}
