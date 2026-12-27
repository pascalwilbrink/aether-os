import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import {
  BriefcaseIcon,
  CheckCircleIcon,
  HierarchyIcon,
  UsersIcon,
} from "@aether-os/design";

import { listProjectWorkItems } from "@/lib/api/ergon";
import {
  getTeam,
  listDepartments,
  listPersons,
  listProjects,
  listTeamMembers,
  type Person,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { plural, tabFrom, tintOf } from "@/lib/lists";
import { orgPath, orNotFound } from "@/lib/pages";
import { initials } from "@/lib/sidebar";
import { TEAM_TABS, teamProjects, type TeamProject } from "@/lib/teams";

import { ActionButton } from "../../../../components/action-button";
import { CreateDialog } from "../../../../components/create-dialog";
import {
  BackLink,
  Badge,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Panel,
  PanelLink,
  RowIcon,
  Rows,
  RowText,
  StatTiles,
  Tabs,
} from "../../../../components/detail";
import {
  addTeamMemberAction,
  archiveTeamAction,
  removeTeamMemberAction,
  updateTeamAction,
} from "../actions";
import { TeamForm } from "../team-form";
import { AddMemberForm } from "./add-member-form";

type Props = PageProps<"/orgs/[organizationId]/teams/[teamId]">;

/**
 * A team: totals, then tabs (`?tab=`): an overview (its members, the
 * projects it has work in), its members (add and remove them) and its
 * projects (its work in Ergon, read only). "Team settings" changes its
 * name, description and departments, or archives it.
 */
export default function TeamPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the team" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, teamId } = await params;
  const tab = tabFrom(TEAM_TABS, (await searchParams).tab);
  const base = orgPath(organizationId, `/teams/${teamId}`);
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const team = await orNotFound(getTeam(token, organizationId, teamId));
  const [departments, members, persons, projects] = await Promise.all([
    listDepartments(token, organizationId),
    listTeamMembers(token, organizationId, teamId),
    listPersons(token, organizationId),
    listProjects(token, organizationId),
  ]);
  // The team's work: every active project's work items (Ergon, optional), a call per project.
  const work = await Promise.all(
    projects
      .filter((project) => project.status === "active")
      .map(async (project) => ({
        id: project.id,
        name: project.name,
        work: await listProjectWorkItems(token, organizationId, project.id),
      })),
  ).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });

  const active = team.status === "active";
  const personById = new Map(persons.map((person) => [person.id, person]));
  const teamPersons = members
    .map((member) => personById.get(member.personId))
    .filter((person): person is Person => person !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
  const memberIds = new Set(members.map((member) => member.personId));
  const teamDepartments = departments.filter((d) =>
    team.departmentIds.includes(d.id),
  );
  const contributions = work === null ? null : teamProjects(teamId, work);
  const unavailable = work === null ? "Ergon can't be reached" : undefined;

  const stats = [
    { label: "People", value: String(teamPersons.length), Icon: UsersIcon },
    {
      label: "Departments",
      value: String(teamDepartments.length),
      Icon: HierarchyIcon,
    },
    {
      label: "Projects",
      value: contributions === null ? "—" : String(contributions.length),
      title: unavailable,
      Icon: BriefcaseIcon,
    },
    {
      label: "Open work items",
      value:
        contributions === null
          ? "—"
          : String(contributions.reduce((sum, p) => sum + p.open, 0)),
      title: unavailable,
      Icon: CheckCircleIcon,
    },
  ];

  const memberRows = teamPersons.map((person) => ({
    key: person.id,
    href: orgPath(organizationId, `/people/${person.id}`),
    icon: initials(person.name),
    tint: tintOf(person.id),
    round: true,
    title: person.name,
    detail: person.role ?? person.email,
    aside: person.userId ? <span>Human</span> : <Badge>Not signed up</Badge>,
  }));

  return (
    <div className="space-y-8">
      <BackLink href={orgPath(organizationId, "/teams")} label="Teams" />

      <DetailHeader
        Icon={UsersIcon}
        tint={tintOf(team.id)}
        name={team.name}
        status={team.status}
        description={team.description}
        meta={[
          teamDepartments.length > 0
            ? teamDepartments.map((d) => d.name).join(", ")
            : "No department",
          "Managed by Polis",
        ]}
        action={
          active ? (
            <CreateDialog
              label="Team settings"
              title="Team settings"
              description={`Change ${team.name}'s name, description and departments, or archive it.`}
              variant="secondary"
            >
              <TeamForm
                action={updateTeamAction.bind(null, organizationId, teamId)}
                departments={departments}
                initial={team}
                submitLabel="Save"
              />
              <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                <p className="text-sm font-medium">Archive</p>
                <p className="mt-1 mb-3 text-sm text-zinc-500">
                  An archived team keeps its members but takes no changes, and
                  can&apos;t be restored.
                </p>
                <ActionButton
                  action={archiveTeamAction.bind(null, organizationId, teamId)}
                  label="Archive team"
                  pendingLabel="Archiving…"
                  confirm={`Archive ${team.name}? It keeps its members but takes no changes afterwards, and can't be undone.`}
                  danger
                />
              </div>
            </CreateDialog>
          ) : null
        }
      />

      <StatTiles stats={stats} />

      <Tabs label="Team sections" tabs={TEAM_TABS} current={tab} base={base} />

      {tab === "members" ? (
        <Panel
          title="Members"
          description={
            active
              ? "The people in this team. Someone can be in many teams."
              : "An archived team keeps its members but takes no changes."
          }
        >
          {teamPersons.length === 0 ? (
            <Empty>No one is in the team yet.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {teamPersons.map((person) => (
                <li
                  key={person.id}
                  className="flex items-center gap-4 px-6 py-3.5"
                >
                  <RowIcon
                    icon={initials(person.name)}
                    tint={tintOf(person.id)}
                    round
                  />
                  <Link
                    href={orgPath(organizationId, `/people/${person.id}`)}
                    className="min-w-0 flex-1 hover:underline"
                  >
                    <RowText
                      title={person.name}
                      detail={person.role ?? person.email}
                    />
                  </Link>
                  {person.userId ? null : <Badge>Not signed up</Badge>}
                  {active ? (
                    <ActionButton
                      action={removeTeamMemberAction.bind(
                        null,
                        organizationId,
                        teamId,
                        person.id,
                      )}
                      label="Remove"
                      pendingLabel="Removing…"
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {active ? (
            <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
              <AddMemberForm
                action={addTeamMemberAction.bind(null, organizationId, teamId)}
                candidates={persons.filter(
                  (person) => !memberIds.has(person.id),
                )}
              />
            </div>
          ) : null}
        </Panel>
      ) : tab === "projects" ? (
        <Panel
          title="Projects"
          description="Projects with work assigned to this team in Ergon."
        >
          <WorkRows organizationId={organizationId} projects={contributions} />
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <Panel
              title="Team participants"
              description="The people working together here."
              aside={
                active ? (
                  <PanelLink href={`${base}?tab=members`}>
                    Manage members
                  </PanelLink>
                ) : null
              }
            >
              <Rows items={memberRows} empty="No one is in the team yet." />
            </Panel>
          </div>
          <div className="lg:col-span-2">
            <Panel
              title="Current work"
              description="Projects this team has work in."
            >
              <WorkRows
                organizationId={organizationId}
                projects={
                  contributions?.filter((project) => project.open > 0) ?? null
                }
                empty="No open work assigned to this team."
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/** Projects with the team's work: how much is open, done and blocked. */
function WorkRows({
  organizationId,
  projects,
  empty = "No work is assigned to this team yet.",
}: {
  organizationId: string;
  projects: TeamProject[] | null;
  empty?: string;
}) {
  if (projects === null)
    return <Empty>Ergon can&apos;t be reached right now.</Empty>;
  return (
    <Rows
      empty={empty}
      items={projects.map((project) => ({
        key: project.id,
        href: orgPath(organizationId, `/projects/${project.id}`),
        icon: <BriefcaseIcon width={18} height={18} />,
        tint: "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
        title: project.name,
        detail: `${plural(project.open, "open item", "open items")} · ${project.done} of ${project.total} done`,
        aside:
          project.blocked > 0 ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
              {project.blocked} blocked
            </span>
          ) : null,
      }))}
    />
  );
}
