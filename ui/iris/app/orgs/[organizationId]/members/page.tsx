import Link from "next/link";
import { Suspense } from "react";

import { DataTable, NameCell, Pill } from "@aether-os/harmonia";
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
        <DataTable
          rows={members}
          rowKey={(member) => member.membershipId}
          empty="Nobody yet."
          columns={[
            {
              key: "name",
              label: "Name",
              cell: (member) => (
                <NameCell
                  name={`${member.name}${member.subject === session.sub ? " (you)" : ""}${member.disabled ? " (disabled)" : ""}`}
                  detail={member.detail}
                />
              ),
            },
            {
              key: "since",
              label: "Member since",
              cell: (member) => formatTime(member.since),
            },
            {
              key: "role",
              label: "Role",
              cell: (member) => member.roles.map(roleLabel).join(", "),
            },
          ]}
        />
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owners and admins give people access and change their roles in {atlas}
          , where the organization&apos;s people, departments and teams are
          managed.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Service accounts</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          What tasks and automations run as: never a person. A task runs as one
          with a role in its project.
        </p>
        <DataTable
          rows={rows}
          rowKey={({ account }) => account.id}
          empty="No service accounts yet."
          columns={[
            {
              key: "name",
              label: "Name",
              cell: ({ account }) => (
                <NameCell name={account.name} detail={account.description} />
              ),
            },
            {
              key: "status",
              label: "Status",
              cell: ({ account }) =>
                account.status === "active" ? (
                  <Pill tone="good">Active</Pill>
                ) : (
                  <Pill tone="neutral">Disabled</Pill>
                ),
            },
            {
              key: "role",
              label: "Role",
              cell: ({ membership }) =>
                membership ? (
                  membership.roles.map(roleLabel).join(", ")
                ) : (
                  <span className="text-amber-700 dark:text-amber-300">
                    No role: it can&apos;t do anything.
                  </span>
                ),
            },
          ]}
        />
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owners and admins create them and change their roles in {atlas}. Their
          role in a project is given on the project&apos;s page.
        </p>
      </section>
    </div>
  );
}
