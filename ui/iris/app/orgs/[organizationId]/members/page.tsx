import Link from "next/link";
import { Suspense } from "react";

import { listOrganizationUsers, listServiceAccounts } from "@/lib/api/pistis";
import { getOrganization, listMemberships } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { people, roleLabel, serviceAccountRows } from "@/lib/members";
import { formatTime } from "@/lib/tasks";

type Props = PageProps<"/orgs/[organizationId]/members">;

/**
 * The organization's people and service accounts, and their organization
 * roles, to look at: both are managed in Atlas.
 */
export default function MembersPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Members {...props} />
    </Suspense>
  );
}

async function Members({ params }: Props) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/members`,
  );
  const token = session.accessToken;
  const [organization, userMemberships, accountMemberships, users, accounts] =
    await Promise.all([
      getOrganization(token, organizationId),
      listMemberships(token, organizationId, "user"),
      listMemberships(token, organizationId, "service_account"),
      listOrganizationUsers(token, organizationId),
      listServiceAccounts(token, organizationId),
    ]);
  const members = people(userMemberships.items, users.items);
  const rows = serviceAccountRows(accounts.items, accountMemberships.items);

  const atlas = (
    <a
      href={`${config.atlasUrl}/orgs/${organizationId}/members`}
      className="underline"
    >
      Atlas
    </a>
  );

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={`/orgs/${organizationId}`} className="underline">
            {organization.name}
          </Link>
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Members</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Organization roles. Roles in a project are on the project&apos;s page.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">People</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1 font-normal">Name</th>
              <th className="py-1 font-normal">Member since</th>
              <th className="py-1 font-normal">Role</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const self = member.subject === session.sub;
              return (
                <tr
                  key={member.membershipId}
                  className="border-t border-zinc-200 align-top dark:border-zinc-800"
                >
                  <td className="py-2">
                    <div>
                      {member.name}
                      {self ? (
                        <span className="text-zinc-500"> (you)</span>
                      ) : null}
                      {member.disabled ? (
                        <span className="text-zinc-500"> (disabled)</span>
                      ) : null}
                    </div>
                    {member.detail ? (
                      <div className="text-xs text-zinc-500">
                        {member.detail}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2 text-zinc-600 dark:text-zinc-400">
                    {formatTime(member.since)}
                  </td>
                  <td className="py-2">
                    {member.roles.map(roleLabel).join(", ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owners and admins give people access and change their roles in{" "}
          {atlas}, where the organization&apos;s people, departments and teams
          are managed.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Service accounts</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          What tasks and automations run as: never a person. A task runs as one
          with a role in its project.
        </p>
        {rows.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No service accounts yet.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-normal">Name</th>
                <th className="py-1 font-normal">Status</th>
                <th className="py-1 font-normal">Role</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ account, membership }) => (
                <tr
                  key={account.id}
                  className="border-t border-zinc-200 align-top dark:border-zinc-800"
                >
                  <td className="py-2">
                    <div>{account.name}</div>
                    {account.description ? (
                      <div className="text-xs text-zinc-500">
                        {account.description}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2">
                    {account.status === "active" ? "Active" : "Disabled"}
                  </td>
                  <td className="py-2">
                    {membership ? (
                      membership.roles.map(roleLabel).join(", ")
                    ) : (
                      <span className="text-xs text-amber-700 dark:text-amber-300">
                        No role: it can&apos;t do anything.
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owners and admins create them and change their roles in {atlas}. Their
          role in a project is given on the project&apos;s page.
        </p>
      </section>
    </div>
  );
}
