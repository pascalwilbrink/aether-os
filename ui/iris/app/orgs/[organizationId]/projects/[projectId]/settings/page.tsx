import Link from "next/link";
import { Suspense } from "react";

import {
  ActionButton,
  DataTable,
  NameCell,
  SectionNav,
} from "@aether-os/harmonia";
import { RoleForm } from "@/app/components/action-forms";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { ApiError } from "@/lib/api/http";
import { listOrganizationUsers, listServiceAccounts } from "@/lib/api/pistis";
import {
  getProject,
  listMemberships,
  listProjectMemberships,
} from "@/lib/api/polis";
import {
  listRepositories,
  listRepositoryLinks,
  orUnavailable,
} from "@/lib/api/proxenos";
import { getProjectBudget } from "@/lib/api/pylon";
import { requireOrganization } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { linkableRepositories } from "@/lib/github";
import {
  people,
  PROJECT_ROLES,
  projectAccess,
  roleLabel,
  serviceAccountMembers,
  serviceAccountRows,
  withoutProjectRole,
} from "@/lib/members";

import { GrantAccessForm } from "../access-form";
import {
  changeProjectRoleAction,
  removeProjectRoleAction,
  setProjectBudgetAction,
  unlinkRepositoryAction,
} from "../actions";
import { LinkRepositoryForm } from "../link-repository-form";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/settings">;

/** A project's settings: its repositories, who has a role in it, and its budget. */
export default function ProjectSettingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Settings {...props} />
    </Suspense>
  );
}

/** Reading members needs `member:read` (every organization role has it); without it, less to show. */
const orEmpty = <T,>(
  promise: Promise<{ items: T[]; nextCursor: string | null }>,
) =>
  promise.catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 403)
      return { items: [] as T[], nextCursor: null };
    throw error;
  });

async function Settings({ params }: Props) {
  const { organizationId, projectId } = await params;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/projects/${projectId}/settings`,
  );
  // Where GitHub is connected: Atlas, by owners and admins.
  const integrationsUrl = `${config.atlasUrl}/orgs/${organizationId}/integrations`;
  const [
    project,
    serviceAccounts,
    grants,
    userMemberships,
    accountMemberships,
    users,
    links,
    repositories,
    budget,
  ] = await Promise.all([
    getProject(token, organizationId, projectId),
    orEmpty(listServiceAccounts(token, organizationId)),
    listProjectMemberships(token, organizationId, projectId),
    orEmpty(listMemberships(token, organizationId, "user")),
    orEmpty(listMemberships(token, organizationId, "service_account")),
    orEmpty(listOrganizationUsers(token, organizationId)),
    orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
    orUnavailable(listRepositories(token, organizationId)),
    getProjectBudget(token, organizationId, projectId),
  ]);
  const members = [
    ...people(userMemberships.items, users.items),
    ...serviceAccountMembers(
      serviceAccountRows(serviceAccounts.items, accountMemberships.items),
    ),
  ];
  const access = projectAccess(grants.items, members);
  const candidates = withoutProjectRole(members, grants.items).map(
    (member) => ({
      value: `${member.subjectType}:${member.subject}`,
      label: `${member.name}${member.subjectType === "service_account" ? " (service account)" : ""}`,
    }),
  );
  const accessRef = (membershipId: string) => ({
    organizationId,
    projectId,
    membershipId,
  });
  const linkable = linkableRepositories(repositories.items, links.items);

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>

      <SectionNav
        label="Settings"
        sections={[
          {
            key: "repositories",
            label: "Repositories",
            content: (
              <>
                <section id="repositories" className="space-y-3">
                  <div>
                    <h2 className="font-medium">Repositories</h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      Repositories this project&apos;s tasks can work in: the
                      agent commits in a copy, and its work arrives as a pull
                      request. They come from the organization&apos;s{" "}
                      <a href={integrationsUrl} className="underline">
                        GitHub
                      </a>{" "}
                      connection, which its owners and admins manage in Atlas.
                    </p>
                  </div>
                  {links.unavailable ? (
                    <p className="text-sm text-amber-700 dark:text-amber-300">
                      Repositories can&apos;t be shown right now (Proxenos
                      isn&apos;t answering, or no GitHub App is set up yet).
                    </p>
                  ) : (
                    <>
                      {links.items.length === 0 ? (
                        <p className="text-sm text-zinc-600 dark:text-zinc-400">
                          No repositories linked yet.
                        </p>
                      ) : (
                        <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                          {links.items.map((link) => (
                            <li
                              key={link.id}
                              className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                            >
                              <div>
                                <span className="font-medium">
                                  {link.repository.fullName}
                                </span>{" "}
                                <span className="text-xs text-zinc-500">
                                  pull requests into{" "}
                                  <span className="font-mono">
                                    {link.repository.defaultBranch}
                                  </span>
                                </span>
                              </div>
                              <ActionButton
                                action={unlinkRepositoryAction.bind(null, {
                                  organizationId,
                                  projectId,
                                  linkId: link.id,
                                })}
                                label="Unlink"
                                pendingLabel="Unlinking…"
                                confirm={`Unlink ${link.repository.fullName} from ${project.name}? New tasks can't use it; tasks already running keep their copy.`}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                      <LinkRepositoryForm
                        project={{ organizationId, projectId }}
                        repositories={linkable.map(({ id, fullName }) => ({
                          id,
                          name: fullName,
                        }))}
                        connectHref={integrationsUrl}
                        unavailable={repositories.unavailable}
                      />
                    </>
                  )}
                </section>
              </>
            ),
          },
          {
            key: "access",
            label: "Access",
            content: (
              <>
                <section id="access" className="space-y-3">
                  <div>
                    <h2 className="font-medium">Access</h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      Roles in this project. The organization&apos;s owners and
                      admins are admins here already; a task runs as a service
                      account with a role here.{" "}
                      <Link
                        href={`/orgs/${organizationId}/members`}
                        className="underline"
                      >
                        Members
                      </Link>
                    </p>
                  </div>
                  <DataTable
                    rows={access}
                    rowKey={({ membership }) => membership.id}
                    empty="Nobody has a role here yet."
                    columns={[
                      {
                        key: "name",
                        label: "Name",
                        cell: ({ membership, member }) => (
                          <NameCell
                            name={
                              member?.name ??
                              `${membership.subject.slice(0, 8)}…`
                            }
                            detail={
                              membership.subjectType === "service_account"
                                ? "Service account"
                                : undefined
                            }
                          />
                        ),
                      },
                      {
                        key: "role",
                        label: "Role",
                        cell: ({ membership }) => (
                          <RoleForm
                            action={changeProjectRoleAction.bind(
                              null,
                              accessRef(membership.id),
                            )}
                            roles={PROJECT_ROLES}
                            current={membership.role}
                          />
                        ),
                      },
                      {
                        key: "actions",
                        label: "Actions",
                        hideLabel: true,
                        right: true,
                        cell: ({ membership, member }) => (
                          <ActionButton
                            action={removeProjectRoleAction.bind(
                              null,
                              accessRef(membership.id),
                            )}
                            label="Remove"
                            pendingLabel="Removing…"
                            confirm={`Remove ${member?.name ?? "their"} role (${roleLabel(membership.role)}) in ${project.name}?`}
                          />
                        ),
                      },
                    ]}
                  />
                  <GrantAccessForm
                    project={{ organizationId, projectId }}
                    candidates={candidates}
                  />
                </section>
              </>
            ),
          },
          {
            key: "budget",
            label: "Budget",
            content: (
              <>
                <section id="budget" className="space-y-3">
                  <div>
                    <h2 className="font-medium">Budget</h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      What this project&apos;s model calls cost this month; at
                      its limit, its tasks pause until it&apos;s raised or the
                      next month starts. The organization has{" "}
                      <Link
                        href={`/orgs/${organizationId}/budget`}
                        className="underline"
                      >
                        a budget
                      </Link>{" "}
                      too.
                    </p>
                  </div>
                  <BudgetMeter budget={budget} />
                  <BudgetForm
                    budget={budget}
                    action={setProjectBudgetAction.bind(null, {
                      organizationId,
                      projectId,
                    })}
                  />
                </section>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
