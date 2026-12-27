import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import {
  AgentIcon,
  BookIcon,
  BriefcaseIcon,
  BuildingIcon,
  UsersIcon,
} from "@aether-os/design";

import { listAgents } from "@/lib/api/agora";
import {
  listOrganizationWorkItems,
  listProjectWorkItems,
} from "@/lib/api/ergon";
import { listDepartmentKnowledge, type KnowledgeItem } from "@/lib/api/seshat";
import {
  getDepartment,
  getOrganization,
  listPersons,
  listProjects,
  listProjectsInDepartment,
  listTeamMembers,
  listTeams,
  type Person,
  type Project,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import {
  contextOf,
  DEPARTMENT_TABS,
  departmentAgents,
  tabOf,
  type DepartmentAgent,
  type DepartmentTab,
} from "@/lib/departments";
import { plural, tintOf } from "@/lib/lists";
import { orgPath, orNotFound } from "@/lib/pages";
import { initials } from "@/lib/sidebar";

import { ActionButton } from "../../../../components/action-button";
import { CreateDialog } from "../../../../components/create-dialog";
import {
  BackLink,
  Badge,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Facts,
  Panel,
  PanelLink,
  RowIcon,
  Rows,
  RowText,
  shortDate,
  StatTiles,
  Tabs,
} from "../../../../components/detail";
import { archiveDepartmentAction, updateDepartmentAction } from "../actions";
import { DepartmentForm } from "../department-form";

type Props = PageProps<"/orgs/[organizationId]/departments/[departmentId]">;

/**
 * A department: totals, then tabs (`?tab=`): an overview (what it is, its
 * latest knowledge), its teams, people, projects and knowledge (Seshat,
 * read only). "Manage department" changes its name and description or
 * archives it.
 */
export default function DepartmentPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The agents working in the department: responsible in Ergon for its work
 * (outside projects, marked with it, or in its projects), named from Agora.
 * Null when either doesn't answer. Reads every active project's work (a call
 * per project), since work in another project can be marked with it too.
 */
async function agentsOf(
  token: string,
  organizationId: string,
  departmentId: string,
  projectIds: string[],
): Promise<DepartmentAgent[] | null> {
  try {
    const [projects, outside, agents] = await Promise.all([
      listProjects(token, organizationId),
      listOrganizationWorkItems(token, organizationId),
      listAgents(token, organizationId),
    ]);
    const inProjects = await Promise.all(
      projects
        .filter((project) => project.status === "active")
        .map((project) =>
          listProjectWorkItems(token, organizationId, project.id),
        ),
    );
    return departmentAgents(
      departmentId,
      projectIds,
      [...outside, ...inProjects.flat()],
      agents,
    );
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, departmentId } = await params;
  const tab = tabOf((await searchParams).tab);
  const base = orgPath(organizationId, `/departments/${departmentId}`);
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const department = await orNotFound(
    getDepartment(token, organizationId, departmentId),
  );
  const [organization, persons, teams, projects, knowledge] = await Promise.all(
    [
      getOrganization(token, organizationId),
      listPersons(token, organizationId, { departmentId }),
      listTeams(token, organizationId, { departmentId }),
      listProjectsInDepartment(token, organizationId, departmentId),
      // Seshat only adds the knowledge: the page works without it.
      listDepartmentKnowledge(token, organizationId, departmentId).catch(
        (error: unknown) => {
          unstable_rethrow(error);
          return null;
        },
      ),
    ],
  );
  const teamMembers =
    tab === "teams"
      ? new Map(
          await Promise.all(
            teams.map(
              async (team) =>
                [
                  team.id,
                  (await listTeamMembers(token, organizationId, team.id))
                    .length,
                ] as const,
            ),
          ),
        )
      : null;

  const active = department.status === "active";
  const activeTeams = teams.filter((team) => team.status === "active");
  const activeProjects = projects.filter(
    (project) => project.status === "active",
  );
  const agents = await agentsOf(
    token,
    organizationId,
    departmentId,
    projects.map((project) => project.id),
  );

  const stats = [
    { label: "Teams", value: String(activeTeams.length) },
    { label: "People", value: String(persons.length) },
    {
      label: "AI agents",
      value: agents === null ? "—" : String(agents.length),
      title:
        agents === null
          ? "Ergon or Agora can't be reached"
          : "Agents responsible for the department's work (Ergon)",
    },
    { label: "Active projects", value: String(activeProjects.length) },
  ];

  return (
    <div className="space-y-8">
      <BackLink
        href={orgPath(organizationId, "/departments")}
        label="Departments"
      />

      <DetailHeader
        Icon={BuildingIcon}
        tint={tintOf(department.id)}
        name={department.name}
        status={department.status}
        description={department.description}
        action={
          active ? (
            <CreateDialog
              label="Manage department"
              title="Manage department"
              description={`Change ${department.name}'s name and description, or archive it.`}
              variant="secondary"
            >
              <DepartmentForm
                action={updateDepartmentAction.bind(
                  null,
                  organizationId,
                  departmentId,
                )}
                initial={department}
                submitLabel="Save"
              />
              <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                <p className="text-sm font-medium">Archive</p>
                <p className="mt-1 mb-3 text-sm text-zinc-500">
                  An archived department takes no new projects, people or teams,
                  and can&apos;t be restored. Polis refuses while it has active
                  projects.
                </p>
                <ActionButton
                  action={archiveDepartmentAction.bind(
                    null,
                    organizationId,
                    departmentId,
                  )}
                  label="Archive department"
                  pendingLabel="Archiving…"
                  confirm={`Archive ${department.name}? It takes no new projects, people or teams afterwards, and can't be undone.`}
                  danger
                />
              </div>
            </CreateDialog>
          ) : null
        }
      />

      <StatTiles stats={stats} />

      <Tabs
        label="Department sections"
        tabs={DEPARTMENT_TABS}
        current={tab}
        base={base}
      />

      <TabContent
        tab={tab}
        organizationId={organizationId}
        base={base}
        context={contextOf(
          department.name,
          organization.name,
          persons.length,
          activeTeams.length,
          activeProjects.length,
        )}
        department={department}
        persons={persons}
        teams={teams}
        teamMembers={teamMembers}
        projects={projects}
        agents={agents}
        knowledge={knowledge}
      />
    </div>
  );
}

function TabContent({
  tab,
  organizationId,
  base,
  context,
  department,
  persons,
  teams,
  teamMembers,
  projects,
  agents,
  knowledge,
}: {
  tab: DepartmentTab;
  organizationId: string;
  base: string;
  context: string;
  department: { slug: string; createdAt: string };
  persons: Person[];
  teams: { id: string; name: string; description: string; status: string }[];
  teamMembers: Map<string, number> | null;
  projects: Project[];
  agents: DepartmentAgent[] | null;
  knowledge: KnowledgeItem[] | null;
}) {
  const link = (path: string) => orgPath(organizationId, path);

  if (tab === "teams") {
    return (
      <Panel
        title="Teams"
        description="Teams with this department among theirs."
      >
        <Rows
          empty="No teams are in it."
          items={teams.map((team) => ({
            key: team.id,
            href: link(`/teams/${team.id}`),
            icon: <UsersIcon width={18} height={18} />,
            tint: tintOf(team.id),
            title: team.name,
            detail: team.description || "No description",
            aside: (
              <>
                {teamMembers
                  ? plural(teamMembers.get(team.id) ?? 0, "member", "members")
                  : null}
                {team.status === "archived" ? <Badge>Archived</Badge> : null}
              </>
            ),
          }))}
        />
      </Panel>
    );
  }

  if (tab === "people") {
    return (
      <Panel
        title="People"
        description="The people in this department (someone can be in many)."
      >
        <Rows
          empty="No one is in it."
          items={persons.map((person) => ({
            key: person.id,
            href: link(`/people/${person.id}`),
            icon: initials(person.name),
            tint: tintOf(person.id),
            round: true,
            title: person.name,
            detail: [person.role, person.email].filter(Boolean).join(" · "),
            aside: person.userId ? null : <Badge>Not signed up</Badge>,
          }))}
        />
      </Panel>
    );
  }

  if (tab === "agents") {
    return (
      <Panel
        title="Agents"
        description="Agents responsible for the department's work in Ergon: work marked with the department, or in its projects."
      >
        {agents === null ? (
          <Empty>Ergon or Agora can&apos;t be reached right now.</Empty>
        ) : (
          <Rows
            empty="No agent is responsible for any of the department's work."
            items={agents.map((agent) => ({
              key: agent.id,
              href: link(`/agents/${agent.id}`),
              icon: <AgentIcon width={18} height={18} />,
              tint: tintOf(agent.id),
              title: agent.name,
              detail: `${plural(agent.open, "open work item", "open work items")} · ${agent.done} done`,
              aside:
                agent.status === "missing" ? (
                  <Badge>Unknown agent</Badge>
                ) : agent.status === "archived" ? (
                  <Badge>Archived</Badge>
                ) : agent.published ? (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
                    Active
                  </span>
                ) : (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
                    Not published
                  </span>
                ),
            }))}
          />
        )}
      </Panel>
    );
  }

  if (tab === "projects") {
    return (
      <Panel
        title="Projects"
        description="Projects in this department. They're created and moved between departments in Iris."
      >
        <Rows
          empty="No projects in it."
          items={projects.map((project) => ({
            key: project.id,
            href: link(`/projects/${project.id}`),
            icon: <BriefcaseIcon width={18} height={18} />,
            tint: VIOLET,
            title: project.name,
            detail: project.description || "No description",
            aside:
              project.status === "archived" ? <Badge>Archived</Badge> : null,
          }))}
        />
      </Panel>
    );
  }

  if (tab === "knowledge") {
    return (
      <Panel
        title="Knowledge"
        description="The department's decisions, facts, conventions and lessons, seen by every project in it (Seshat). Written and reviewed in Iris."
      >
        {knowledge === null ? (
          <p className="px-6 py-10 text-center text-sm text-zinc-500">
            Seshat can&apos;t be reached right now.
          </p>
        ) : (
          <KnowledgeRows items={knowledge} />
        )}
      </Panel>
    );
  }

  // Overview
  const latest =
    knowledge?.filter((item) => item.status === "accepted").slice(0, 4) ?? null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title="Organizational context">
        <div className="px-6 pb-6">
          <p className="text-zinc-500">{context}</p>
          <div className="mt-5">
            <Facts
              facts={[
                [
                  "Slug",
                  <span key="slug" className="font-mono">
                    {department.slug}
                  </span>,
                ],
                ["Created", shortDate(department.createdAt)],
                ["Service of record", "Polis"],
              ]}
            />
          </div>
        </div>
      </Panel>
      <Panel
        title="Latest knowledge"
        aside={
          latest && latest.length > 0 ? (
            <PanelLink href={`${base}?tab=knowledge`}>View all</PanelLink>
          ) : null
        }
      >
        {latest === null ? (
          <p className="px-6 pb-8 text-sm text-zinc-500">
            Seshat can&apos;t be reached right now.
          </p>
        ) : latest.length === 0 ? (
          <p className="px-6 pb-8 text-sm text-zinc-500">
            No accepted knowledge yet. It&apos;s written and reviewed in Iris.
          </p>
        ) : (
          <div className="px-6 pb-6">
            <ul className="space-y-3">
              {latest.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-4 rounded-xl border border-zinc-200 px-4 py-3 dark:border-zinc-800"
                >
                  <RowIcon
                    icon={<BookIcon width={18} height={18} />}
                    tint={VIOLET}
                  />
                  <RowText title={item.title} detail={capitalize(item.type)} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>
    </div>
  );
}

const VIOLET =
  "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300";
const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const KNOWLEDGE_STATUS: Record<KnowledgeItem["status"], string> = {
  accepted:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  proposed:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  rejected:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  superseded:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  retired:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
};

function KnowledgeRows({ items }: { items: KnowledgeItem[] }) {
  if (items.length === 0) {
    return <Empty>No knowledge yet.</Empty>;
  }
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-4 px-6 py-3.5">
          <RowIcon icon={<BookIcon width={18} height={18} />} tint={VIOLET} />
          <RowText
            title={item.title}
            detail={`${capitalize(item.type)} · version ${item.version}`}
          />
          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${KNOWLEDGE_STATUS[item.status]}`}
          >
            {item.status}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Skeleton() {
  return <DetailSkeleton label="Loading the department" />;
}
