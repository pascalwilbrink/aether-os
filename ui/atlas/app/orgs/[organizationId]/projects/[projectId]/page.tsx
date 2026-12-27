import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import {
  AlertIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  CheckCircleIcon,
  FolderIcon,
  KeyIcon,
  TargetIcon,
  UsersIcon,
} from "@aether-os/design";

import { loadAccess } from "@/lib/access";
import { listProjectWorkItems } from "@/lib/api/ergon";
import { listServiceAccounts } from "@/lib/api/pistis";
import {
  getProject,
  listDepartments,
  listMemberships,
  listProjectMemberships,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { timeAgo } from "@/lib/dashboard";
import { plural, tabFrom, tintOf } from "@/lib/lists";
import {
  accountsWithoutProjectRole,
  grantableProjectRoles,
  PROJECT_ROLES,
  projectGrants,
  roleLabel,
  serviceAccountRows,
  withoutProjectRole,
} from "@/lib/members";
import { orgPath, orNotFound } from "@/lib/pages";
import {
  HEALTH_LABEL,
  healthOf,
  healthSummary,
  progressOf,
  PROJECT_TABS,
  recentWork,
  STATUS_LABEL,
  statusCounts,
  timeline,
  workByTeam,
  type Health,
} from "@/lib/projects";
import { initials } from "@/lib/sidebar";

import { ActionButton } from "../../../../components/action-button";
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
  shortDate,
  StatTiles,
  Tabs,
} from "../../../../components/detail";
import { GrantForm, RoleForm } from "../../../../components/role-forms";
import {
  archiveProjectAction,
  changeProjectRoleAction,
  grantProjectRoleAction,
  removeProjectRoleAction,
  setProjectDepartmentAction,
} from "../actions";
import { ProjectDepartmentForm } from "./department-form";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]">;

const HEALTH_TONE: Record<Health, string> = {
  on_track:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  at_risk:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  completed:
    "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  not_started:
    "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
  archived:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  unknown:
    "border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400",
};

const VIOLET =
  "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300";

/**
 * A project: its progress and health from its work in Ergon, then tabs
 * (`?tab=`): an overview (with its department, to move it), who has a role
 * in it (give, change, remove), the teams its work is assigned to and its
 * latest changes; archiving it in the header. What happens in it (tasks,
 * work, repositories, its budget) is in Iris ("Open in Iris").
 */
export default function ProjectPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the project" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  const tab = tabFrom(PROJECT_TABS, query.tab);
  // Set by creating the project when Kairos refused its automation.
  const automationMissing = query.automation === "missing";
  const base = orgPath(organizationId, `/projects/${projectId}`);
  const session = await requireAdmin(organizationId, base);
  const token = session.accessToken;
  const project = await orNotFound(
    getProject(token, organizationId, projectId),
  );
  const [
    { members },
    grants,
    accounts,
    accountMemberships,
    teams,
    departments,
    work,
  ] = await Promise.all([
    loadAccess(session, organizationId),
    listProjectMemberships(token, organizationId, projectId),
    listServiceAccounts(token, organizationId),
    listMemberships(token, organizationId, "service_account"),
    listTeams(token, organizationId),
    listDepartments(token, organizationId),
    // Ergon only adds the progress: the page works without it.
    listProjectWorkItems(token, organizationId, projectId).catch(
      (error: unknown) => {
        unstable_rethrow(error);
        return null;
      },
    ),
  ]);

  const active = project.status === "active";
  const department =
    departments.find((d) => d.id === project.departmentId) ?? null;
  const progress = work === null ? null : progressOf(work, new Date());
  const health = healthOf(project.status, progress);
  const byTeam = work === null ? null : workByTeam(work, teams);
  const dates = work === null ? null : timeline(work);
  const rows = projectGrants(grants, members, accounts);
  const people = rows.filter((row) => row.grant.subjectType === "user");
  const unavailable = work === null ? "Ergon can't be reached" : undefined;

  const stats = [
    {
      label: "Progress",
      value: progress?.percent == null ? "—" : `${progress.percent}%`,
      title: unavailable,
      Icon: TargetIcon,
    },
    {
      label: "People with a role",
      value: String(people.length),
      Icon: KeyIcon,
    },
    {
      label: "Teams involved",
      value: byTeam === null ? "—" : String(byTeam.length),
      title: unavailable,
      Icon: UsersIcon,
    },
    {
      label: "Target date",
      value: dates?.target ? shortDate(dates.target) : "—",
      title: unavailable ?? "The latest due date of its open work",
      Icon: CalendarIcon,
    },
  ];

  return (
    <div className="space-y-8">
      <BackLink href={orgPath(organizationId, "/projects")} label="Projects" />

      <DetailHeader
        Icon={FolderIcon}
        tint={VIOLET}
        name={project.name}
        status={project.status}
        badge={
          health === "archived" ? undefined : (
            <span
              className={`rounded-full border px-3 py-1 text-xs font-medium tracking-normal ${HEALTH_TONE[health]}`}
              title={unavailable}
            >
              {HEALTH_LABEL[health]}
            </span>
          )
        }
        description={project.description}
        meta={[
          department?.name ?? "No department",
          progress && progress.total > 0
            ? plural(
                progress.total - progress.done,
                "open work item",
                "open work items",
              )
            : null,
          "Managed by Polis",
        ].filter((fact): fact is string => fact !== null)}
        action={
          <div className="flex flex-wrap items-start gap-3">
            {active ? (
              <ActionButton
                action={archiveProjectAction.bind(
                  null,
                  organizationId,
                  projectId,
                  project.version,
                )}
                label="Archive project"
                pendingLabel="Archiving…"
                confirm={`Archive ${project.name}? It takes no new tasks or work, its roles stop changing, and it can't be undone.`}
                danger
              />
            ) : null}
            {/* What happens in the project (tasks, work, repositories, its budget) is Iris's. */}
            <a
              href={`${config.irisUrl}/orgs/${organizationId}/projects/${projectId}`}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
            >
              Open in Iris
              <ArrowUpRightIcon width={16} height={16} />
            </a>
          </div>
        }
      />
      {automationMissing ? (
        <p
          role="alert"
          className="rounded-md bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          The project is created, but Kairos couldn&apos;t make its automation
          for assigned work. Add it on the project&apos;s{" "}
          <a
            href={`${config.irisUrl}/orgs/${organizationId}/projects/${projectId}/automations?missing=work`}
            className="underline"
          >
            Automations tab in Iris
          </a>
          .
        </p>
      ) : null}
      <StatTiles stats={stats} />

      <Tabs
        label="Project sections"
        tabs={PROJECT_TABS}
        current={tab}
        base={base}
      />

      {tab === "access" ? (
        <AccessTab
          organizationId={organizationId}
          projectId={projectId}
          projectName={project.name}
          active={active}
          rows={rows}
          roleChoices={(subjectType, subject) => {
            const roles =
              (subjectType === "user"
                ? members.find((m) => m.userId === subject)?.roles
                : accountMemberships.find((m) => m.subject === subject)
                    ?.roles) ?? [];
            return PROJECT_ROLES.filter(({ role }) =>
              grantableProjectRoles(subjectType, roles).includes(role),
            );
          }}
          candidates={[
            ...withoutProjectRole(members, grants).map((member) => ({
              value: `user:${member.userId}`,
              label: `${member.name}${member.email ? ` (${member.email})` : ""}`,
            })),
            ...accountsWithoutProjectRole(
              serviceAccountRows(accounts, accountMemberships),
              grants,
            ).map((account) => ({
              value: `service_account:${account.id}`,
              label: `${account.name} (service account)`,
            })),
          ]}
          admins={members
            .filter((m) =>
              m.roles.some((role) => role === "owner" || role === "admin"),
            )
            .map((m) => m.name)}
        />
      ) : tab === "teams" ? (
        <Panel
          title="Teams"
          description="Teams with work in this project (Ergon)."
        >
          {byTeam === null ? (
            <Empty>Ergon can&apos;t be reached right now.</Empty>
          ) : (
            <Rows
              empty="No work in this project is assigned to a team."
              items={byTeam.map((team) => ({
                key: team.id,
                href: orgPath(organizationId, `/teams/${team.id}`),
                icon: <UsersIcon width={18} height={18} />,
                tint: tintOf(team.id),
                title: team.name,
                detail: `${plural(team.open, "open item", "open items")} · ${team.done} done`,
              }))}
            />
          )}
        </Panel>
      ) : tab === "activity" ? (
        <Panel
          title="Activity"
          description="The project's most recently changed work items."
        >
          {work === null ? (
            <Empty>Ergon can&apos;t be reached right now.</Empty>
          ) : work.length === 0 ? (
            <Empty>No work items yet.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {recentWork(work).map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-4 px-6 py-3.5"
                >
                  <RowIcon
                    icon={
                      item.blocked ? (
                        <AlertIcon width={16} height={16} />
                      ) : (
                        <CheckCircleIcon width={16} height={16} />
                      )
                    }
                    tint={
                      item.blocked
                        ? "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"
                        : item.status === "done"
                          ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    }
                    round
                  />
                  <RowText
                    title={item.title}
                    detail={`${STATUS_LABEL[item.status]}${item.blocked ? " · blocked" : ""}`}
                  />
                  <time
                    dateTime={item.updatedAt}
                    className="shrink-0 text-xs text-zinc-500"
                  >
                    {timeAgo(item.updatedAt, new Date())}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <Panel
              title="Project progress"
              description="Its work items in Ergon and how delivery is going."
              aside={
                progress?.percent != null ? (
                  <span className="text-sm text-violet-600 dark:text-violet-400">
                    {progress.percent}% complete
                  </span>
                ) : null
              }
            >
              <div className="px-6 pb-6">
                <div className="h-2.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div
                    className={`h-full rounded-full ${health === "at_risk" ? "bg-amber-400" : "bg-violet-500"}`}
                    style={{ width: `${progress?.percent ?? 0}%` }}
                  />
                </div>
                <div className="mt-3 flex justify-between text-sm text-zinc-500">
                  <span>
                    {dates?.start
                      ? `Started ${shortDate(dates.start)}`
                      : "Not started"}
                  </span>
                  <span>
                    {dates?.target
                      ? `Target · ${shortDate(dates.target)}`
                      : "No target date"}
                  </span>
                </div>

                {work !== null && work.length > 0 ? (
                  <div className="mt-6 grid grid-cols-5 gap-2 text-center">
                    {statusCounts(work).map(({ status, count }) => (
                      <div
                        key={status}
                        className="rounded-xl border border-zinc-200 px-2 py-3 dark:border-zinc-800"
                      >
                        <p className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                          {count}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {STATUS_LABEL[status]}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <HealthCallout
                  health={health}
                  {...healthSummary(health, progress, byTeam?.length ?? 0)}
                />
              </div>
            </Panel>
          </div>
          <div className="space-y-6 lg:col-span-2">
            <Panel
              title="Department"
              description={
                active
                  ? "The department it belongs to; its people see its work there."
                  : "An archived project stays where it was."
              }
            >
              <div className="px-6 pb-6">
                {active ? (
                  <ProjectDepartmentForm
                    action={setProjectDepartmentAction.bind(
                      null,
                      organizationId,
                      projectId,
                      project.version,
                    )}
                    departments={departments
                      .filter(
                        (d) =>
                          d.status === "active" ||
                          d.id === project.departmentId,
                      )
                      .map((d) => ({
                        id: d.id,
                        name: d.name,
                        archived: d.status !== "active",
                      }))}
                    current={project.departmentId}
                  />
                ) : (
                  <p className="text-sm text-zinc-500">
                    {department?.name ?? "No department"}
                  </p>
                )}
              </div>
            </Panel>
            <Panel
              title="Project team"
              description="Who has a role in this project."
              aside={
                <PanelLink href={`${base}?tab=access`}>View all</PanelLink>
              }
            >
              <Rows
                empty="No one has a role in it yet."
                items={rows.slice(0, 6).map(({ grant, name, detail }) => ({
                  key: grant.id,
                  href:
                    grant.subjectType === "user"
                      ? orgPath(organizationId, "/members")
                      : `${base}?tab=access`,
                  icon:
                    grant.subjectType === "user" ? (
                      initials(name)
                    ) : (
                      <KeyIcon width={16} height={16} />
                    ),
                  tint: tintOf(grant.subject),
                  round: grant.subjectType === "user",
                  title: name,
                  detail: detail ?? roleLabel(grant.role),
                  aside: <span>{roleLabel(grant.role)}</span>,
                }))}
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

function HealthCallout({
  health,
  title,
  detail,
}: {
  health: Health;
  title: string;
  detail: string;
}) {
  const atRisk = health === "at_risk";
  return (
    <div className="mt-6 flex items-start gap-3 rounded-xl border border-zinc-200 px-5 py-4 dark:border-zinc-800">
      <span
        className={
          atRisk
            ? "text-amber-500"
            : health === "on_track" || health === "completed"
              ? "text-emerald-500"
              : "text-zinc-400"
        }
      >
        {atRisk ? (
          <AlertIcon width={20} height={20} />
        ) : (
          <CheckCircleIcon width={20} height={20} />
        )}
      </span>
      <div>
        <p className="font-medium text-zinc-900 dark:text-zinc-100">{title}</p>
        <p className="mt-1 text-sm text-zinc-500">{detail}</p>
      </div>
    </div>
  );
}

/** Who has a role in the project: change or remove it, or give one. */
function AccessTab({
  organizationId,
  projectId,
  projectName,
  active,
  rows,
  roleChoices,
  candidates,
  admins,
}: {
  organizationId: string;
  projectId: string;
  projectName: string;
  active: boolean;
  rows: ReturnType<typeof projectGrants>;
  roleChoices: (
    subjectType: "user" | "service_account",
    subject: string,
  ) => typeof PROJECT_ROLES;
  candidates: { value: string; label: string }[];
  admins: string[];
}) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <Panel
          title={`Roles in the project (${rows.length})`}
          description={
            active
              ? "People and service accounts with a role here."
              : "An archived project's roles don't change."
          }
        >
          {rows.length === 0 ? (
            <Empty>No one has a role in it yet.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {rows.map(({ grant, name, detail }) => (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-center gap-4 px-6 py-3.5"
                >
                  <RowIcon
                    icon={
                      grant.subjectType === "user" ? (
                        initials(name)
                      ) : (
                        <KeyIcon width={16} height={16} />
                      )
                    }
                    tint={tintOf(grant.subject)}
                    round={grant.subjectType === "user"}
                  />
                  <RowText title={name} detail={detail ?? ""} />
                  {active ? (
                    <div className="flex flex-wrap items-start gap-2">
                      <RoleForm
                        action={changeProjectRoleAction.bind(
                          null,
                          organizationId,
                          projectId,
                          grant.id,
                        )}
                        roles={roleChoices(grant.subjectType, grant.subject)}
                        current={grant.role}
                        label={`${name}'s role in ${projectName}`}
                      />
                      <ActionButton
                        action={removeProjectRoleAction.bind(
                          null,
                          organizationId,
                          projectId,
                          grant.id,
                        )}
                        label="Remove"
                        pendingLabel="Removing…"
                      />
                    </div>
                  ) : (
                    <Badge>{roleLabel(grant.role)}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <div className="space-y-6 lg:col-span-2">
        {active ? (
          <Panel
            title="Give a role"
            description="To a member or a service account without one here."
          >
            <div className="px-6 pb-6">
              <GrantForm
                action={grantProjectRoleAction.bind(
                  null,
                  organizationId,
                  projectId,
                )}
                candidates={candidates}
                roles={PROJECT_ROLES}
                defaultRole="editor"
                submitLabel="Give role"
                empty="Every member who could have a role here has one."
              />
              <p className="mt-2 text-xs text-zinc-500">
                Viewers of the organization can only be viewers here, and
                service accounts at most editors; Polis says so if a role is too
                high.
              </p>
            </div>
          </Panel>
        ) : null}
        <Panel title="Admins of every project">
          <p className="px-6 pb-6 text-sm text-zinc-500">
            The organization&apos;s owners and admins:{" "}
            {admins.join(", ") || "none"}.
          </p>
        </Panel>
      </div>
    </div>
  );
}
