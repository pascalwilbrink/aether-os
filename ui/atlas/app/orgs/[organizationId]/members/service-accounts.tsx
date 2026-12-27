import Link from "next/link";

import {
  highestRole,
  ORGANIZATION_ROLES,
  SERVICE_ACCOUNT_ROLES,
  type ServiceAccountRow,
} from "@/lib/members";
import { orgPath } from "@/lib/pages";

import { ActionButton } from "../../../components/action-button";
import { GrantForm, RoleForm } from "../../../components/role-forms";
import { Card, Section } from "../../../components/ui";
import {
  changeRoleAction,
  createServiceAccountAction,
  grantServiceAccountAction,
  removeAccessAction,
  setServiceAccountEnabledAction,
} from "./actions";
import { NewServiceAccountForm } from "./new-service-account-form";

/** The organization's service accounts: their role, disabling them, and a new one. */
export function ServiceAccounts({
  organizationId,
  rows,
}: {
  organizationId: string;
  rows: ServiceAccountRow[];
}) {
  return (
    <Section title={`Service accounts (${rows.length})`}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        What tasks and automations run as: never a person. To run tasks in a
        project, a service account also needs a role there, given on the
        project&apos;s page (Projects). Open one for its API keys.
      </p>
      {rows.length > 0 ? (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {rows.map((row) => (
            <li
              key={row.account.id}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
            >
              <div className="min-w-0">
                <Link
                  href={orgPath(
                    organizationId,
                    `/members/service-accounts/${row.account.id}`,
                  )}
                  className="font-medium hover:underline"
                >
                  {row.account.name}
                </Link>
                {row.account.status === "disabled" ? (
                  <span className="text-sm text-zinc-500"> (disabled)</span>
                ) : null}
                <span className="block truncate text-sm text-zinc-500">
                  {row.account.description}
                </span>
              </div>
              <Controls organizationId={organizationId} row={row} />
            </li>
          ))}
        </ul>
      ) : null}
      <Card>
        <h3 className="mb-3 text-sm font-medium">New service account</h3>
        <NewServiceAccountForm
          action={createServiceAccountAction.bind(null, organizationId)}
          roles={SERVICE_ACCOUNT_ROLES}
        />
      </Card>
    </Section>
  );
}

function Controls({
  organizationId,
  row: { account, membership },
}: {
  organizationId: string;
  row: ServiceAccountRow;
}) {
  const role = membership ? highestRole(membership.roles) : null;
  const active = account.status === "active";
  return (
    <div className="flex flex-wrap items-start gap-2">
      {membership && role ? (
        <RoleForm
          action={changeRoleAction.bind(null, organizationId, membership.id)}
          // One given a higher role through the API keeps showing it.
          roles={ORGANIZATION_ROLES.filter(
            (entry) =>
              entry.role === role || SERVICE_ACCOUNT_ROLES.includes(entry),
          )}
          current={role}
          label={`${account.name}'s role`}
        />
      ) : (
        <div>
          <p className="mb-1 text-xs text-amber-700 dark:text-amber-300">
            No role: it can&apos;t do anything.
          </p>
          <GrantForm
            action={grantServiceAccountAction.bind(null, organizationId)}
            subject={account.id}
            roles={SERVICE_ACCOUNT_ROLES}
            defaultRole="member"
            submitLabel="Give role"
          />
        </div>
      )}
      {membership ? (
        <ActionButton
          action={removeAccessAction.bind(null, organizationId, membership.id)}
          label="Remove role"
          pendingLabel="Removing…"
          confirm={`Remove ${account.name}'s role? It loses its roles in projects too.`}
          danger
        />
      ) : null}
      <ActionButton
        action={setServiceAccountEnabledAction.bind(
          null,
          organizationId,
          account.id,
          !active,
        )}
        label={active ? "Disable" : "Enable"}
        pendingLabel="Saving…"
        confirm={
          active
            ? `Disable ${account.name}? Its tokens and API keys stop working, and tasks can't run as it.`
            : undefined
        }
        danger={active}
      />
    </div>
  );
}
