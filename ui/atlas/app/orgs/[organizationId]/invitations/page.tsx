import Link from "next/link";
import { Suspense } from "react";

import { listOrganizationUsers } from "@/lib/api/pistis";
import { organizationRoles } from "@aether-os/sign-in";

import {
  getOrganizationSettings,
  listInvitations,
  listPersons,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import {
  INVITATION_STATUSES,
  invitationRows,
  statusFrom,
} from "@/lib/invitations";
import { roleLabel } from "@/lib/members";
import { orgPath } from "@/lib/pages";

import { ActionButton } from "../../../components/action-button";
import {
  revokeInvitationAction,
  setRequireVerifiedEmailAction,
} from "./actions";

type Props = PageProps<"/orgs/[organizationId]/invitations">;

/**
 * The organization's invitations (`docs/invitations.md`), by status (pending
 * first), newest first, a page at a time: who, with which role, invited by
 * whom, and what came of it. A pending one can be revoked. People are
 * invited from their page or when they're added.
 */
export default function Invitations({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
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
  const [page, persons, users, settings] = await Promise.all([
    listInvitations(token, organizationId, { status, cursor }),
    listPersons(token, organizationId),
    listOrganizationUsers(token, organizationId),
    getOrganizationSettings(token, organizationId),
  ]);
  const isOwner = organizationRoles(token).includes("owner");
  const requireVerified = settings.invitations.requireVerifiedEmail;
  const rows = invitationRows(page.items, persons, users, new Date());
  const href = (next: { status: string; cursor?: string | null }) =>
    `${path}?${new URLSearchParams({
      status: next.status,
      ...(next.cursor ? { cursor: next.cursor } : {}),
    })}`;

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
          Administration
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">Invitations</span>
      </nav>

      <header>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Invitations
        </h1>
        <p className="mt-2 max-w-3xl text-zinc-500">
          People invited with a role. They get it once they sign up with their
          email address and it&apos;s verified, while the invitation is pending
          and its inviter is still an owner or admin. Invite someone from{" "}
          <Link
            href={orgPath(organizationId, "/people")}
            className="text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
          >
            their page
          </Link>{" "}
          or when you add them.
        </p>
      </header>

      <section
        aria-labelledby="verified-email"
        className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-zinc-200 bg-white px-6 py-5 dark:border-zinc-800 dark:bg-[#141418]"
      >
        <div className="max-w-2xl">
          <h2
            id="verified-email"
            className="font-semibold text-zinc-900 dark:text-zinc-100"
          >
            Verified email address required: {requireVerified ? "on" : "off"}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {requireVerified
              ? "Someone gets their invitation's role only once their email address is verified (through their identity provider, or the link Pistis emails to people who sign up with a password). This keeps a role from going to whoever signs up with an address that isn't theirs."
              : "Someone gets their invitation's role as soon as they sign up with its email address, verified or not. Only do this if you trust every address you invite."}
            {isOwner ? null : " Only owners change this."}
          </p>
        </div>
        {isOwner ? (
          <ActionButton
            action={setRequireVerifiedEmailAction.bind(
              null,
              organizationId,
              !requireVerified,
              settings.version,
            )}
            label={requireVerified ? "Turn off" : "Turn on"}
            pendingLabel="Saving…"
            confirm={
              requireVerified
                ? "Turn off the verified email requirement? Pending invitations of people who have already signed up are granted at once, verified or not."
                : undefined
            }
            danger={requireVerified}
          />
        ) : null}
      </section>

      <nav aria-label="Status" className="flex flex-wrap gap-2">
        {INVITATION_STATUSES.map((entry) => (
          <Link
            key={entry.status}
            href={href({ status: entry.status })}
            aria-current={entry.status === status ? "page" : undefined}
            className={
              entry.status === status
                ? "rounded-full bg-zinc-900 px-3.5 py-1.5 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "rounded-full border border-zinc-200 px-3.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }
          >
            {entry.label}
          </Link>
        ))}
      </nav>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141418]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] tracking-[0.15em] text-zinc-500 uppercase dark:border-zinc-800">
                <th className="px-6 py-4 font-semibold">Person</th>
                <th className="px-4 py-4 font-semibold">Role</th>
                <th className="px-4 py-4 font-semibold">Invited by</th>
                <th className="px-4 py-4 font-semibold">Outcome</th>
                <th className="px-6 py-4 font-semibold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-6 py-12 text-center text-zinc-500"
                  >
                    {cursor
                      ? "No more invitations."
                      : `No ${status} invitations.`}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-6 py-3.5">
                      {row.person ? (
                        <>
                          <Link
                            href={orgPath(
                              organizationId,
                              `/people/${row.personId}`,
                            )}
                            className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                          >
                            {row.person.name}
                          </Link>
                          <p className="text-zinc-500">{row.person.email}</p>
                        </>
                      ) : (
                        <span className="text-zinc-500">Deleted person</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {roleLabel(row.role)}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {row.invitedBy}
                      <p className="text-xs text-zinc-500">
                        {new Date(row.createdAt).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {row.outcome}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      {row.revocable ? (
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
                          danger
                        />
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {cursor || page.nextCursor ? (
          <div className="flex items-center justify-end gap-3 border-t border-zinc-200 px-6 py-3.5 text-sm dark:border-zinc-800">
            {cursor ? (
              <Link
                href={href({ status })}
                className="text-zinc-600 hover:underline dark:text-zinc-300"
              >
                First page
              </Link>
            ) : null}
            {page.nextCursor ? (
              <Link
                href={href({ status, cursor: page.nextCursor })}
                className="text-zinc-600 hover:underline dark:text-zinc-300"
              >
                Next page →
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading invitations"
    >
      <div className={`h-20 w-96 ${block}`} />
      <div className={`h-9 w-80 ${block}`} />
      <div className={`h-[24rem] ${block}`} />
    </div>
  );
}
