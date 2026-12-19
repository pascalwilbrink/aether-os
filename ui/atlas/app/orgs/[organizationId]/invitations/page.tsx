import Link from "next/link";
import { Suspense } from "react";

import { listOrganizationUsers } from "@/lib/api/pistis";
import { listInvitations, listPersons } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import {
  INVITATION_STATUSES,
  invitationRows,
  statusFrom,
} from "@/lib/invitations";
import { roleLabel } from "@/lib/members";
import { orgPath } from "@/lib/pages";

import {
  ActionButton,
  DataTable,
  FilterChip,
  NameCell,
  None,
  OverviewSkeleton,
  PageHeader,
  shortDate,
} from "@aether-os/harmonia";
import { revokeInvitationAction } from "./actions";

type Props = PageProps<"/orgs/[organizationId]/invitations">;

/**
 * The organization's invitations (`docs/invitations.md`), by status (pending
 * first), newest first, a page at a time: who, with which role, invited by
 * whom, and what came of it. A pending one can be revoked. People are
 * invited from their page or when they're added.
 */
export default function Invitations({ params, searchParams }: Props) {
  return (
    <Suspense
      fallback={<OverviewSkeleton label="Loading invitations" totals={false} />}
    >
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId } = await params;
  const query = await searchParams;
  const status = statusFrom(query.status);
  const cursor = typeof query.cursor === "string" ? query.cursor : null;
  const path = orgPath(organizationId, "/invitations");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const [page, persons, users] = await Promise.all([
    listInvitations(token, organizationId, { status, cursor }),
    listPersons(token, organizationId),
    listOrganizationUsers(token, organizationId),
  ]);
  const rows = invitationRows(page.items, persons, users, new Date());
  const href = (next: { status: string; cursor?: string | null }) =>
    `${path}?${new URLSearchParams({
      status: next.status,
      ...(next.cursor ? { cursor: next.cursor } : {}),
    })}`;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Administration", href: orgPath(organizationId) },
          { label: "Invitations" },
        ]}
        title="Invitations"

        description={
          <>
            People invited with a role. They get it once they sign up with their
            email address and it&apos;s verified, while the invitation is
            pending and its inviter is still an owner or admin. Invite someone
            from{" "}
            <Link
              href={orgPath(organizationId, "/people")}
              className="text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
            >
              their page
            </Link>{" "}
            or when you add them.
          </>
        }
      />

      <nav aria-label="Status" className="flex flex-wrap gap-2">
        {INVITATION_STATUSES.map((entry) => (
          <FilterChip
            key={entry.status}
            href={href({ status: entry.status })}
            active={entry.status === status}
          >
            {entry.label}
          </FilterChip>
        ))}
      </nav>

      <DataTable
        minWidth={760}
        rows={rows}
        rowKey={(row) => row.id}
        empty={cursor ? "No more invitations." : `No ${status} invitations.`}
        columns={[
          {
            key: "person",
            label: "Person",
            cell: (row) =>
              row.person ? (
                <NameCell
                  name={
                    <Link
                      href={orgPath(organizationId, `/people/${row.personId}`)}
                      className="hover:underline"
                    >
                      {row.person.name}
                    </Link>
                  }
                  detail={row.person.email}
                />
              ) : (
                <None>Deleted person</None>
              ),
          },
          { key: "role", label: "Role", cell: (row) => roleLabel(row.role) },
          {
            key: "by",
            label: "Invited by",
            cell: (row) => (
              <>
                {row.invitedBy}
                <p className="text-xs text-zinc-500">
                  {shortDate(row.createdAt)}
                </p>
              </>
            ),
          },
          { key: "outcome", label: "Outcome", cell: (row) => row.outcome },
          {
            key: "actions",
            label: "Actions",
            hideLabel: true,
            right: true,
            cell: (row) =>
              row.revocable ? (
                <ActionButton
                  action={revokeInvitationAction.bind(
                    null,
                    organizationId,
                    row.personId,
                    row.version,
                  )}
                  label="Revoke"
                  pendingLabel="Revoking…"
                  confirm={`Revoke ${row.person ? `${row.person.name}'s` : "this"} invitation? They won't get the role when they sign up.`}
                  variant="danger"
                />
              ) : null,
          },
        ]}
        footer={
          cursor || page.nextCursor ? (
            <>
              <span>
                {cursor ? (
                  <Link href={href({ status })} className="hover:underline">
                    First page
                  </Link>
                ) : null}
              </span>
              {page.nextCursor ? (
                <Link
                  href={href({ status, cursor: page.nextCursor })}
                  className="hover:underline"
                >
                  Next page →
                </Link>
              ) : null}
            </>
          ) : undefined
        }
      />
    </div>
  );
}
